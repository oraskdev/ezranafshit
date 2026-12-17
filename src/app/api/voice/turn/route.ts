import { getFlags } from "@/config/flags";
import { runTurn } from "@/conversation/engine";
import { turnInputs } from "@/conversation/turn-route";
import { bearer, fail, logEvent, ndjsonStream, requireGuest, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";
import { recordLatency, recordMetric, recordUsage } from "@/reporting/metrics";
import { RATE_RULES, rateLimit } from "@/security/ratelimit";
import { ContextError, openContext, sealContext } from "@/session/context";
import { acquireTurnLock, listeningSeconds, releaseTurnLock } from "@/session/service";
import { authenticateGuest, saveGuestSession, sessionExpiry } from "@/session/store";

export const dynamic = "force-dynamic";

const MAX_AUDIO_BYTES = 4_000_000;
const ALLOWED_MIME = /^audio\/(webm|ogg|mp4|mpeg|wav|x-wav|aac)(;.*)?$/;

/**
 * Voice pipeline turn: audio -> transcription -> the same screened conversation engine as text
 * -> per-sentence synthesis. Each emitted event carries the session epoch and a sequence number
 * so the client can drop anything that belongs to an interrupted turn.
 * Raw audio is processed in memory and never written anywhere.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const flags = await getFlags();
  if (!flags.voice) return fail("voice_disabled", 503);
  const rl = await rateLimit(RATE_RULES.voiceTurn, session.id);
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });

  if (Number(req.headers.get("content-length") ?? 0) > MAX_AUDIO_BYTES + 300_000) return fail("payload_too_large", 413);
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return fail("bad_request", 400);
  }
  const turnId = String(form.get("turnId") ?? "");
  const clientEpoch = Number(form.get("epoch") ?? "-1");
  const file = form.get("audio");
  const sealed = form.get("context");
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(turnId) || !(file instanceof Blob)) return fail("bad_request", 400);
  const mime = file.type || "audio/webm";
  if (file.size > 0 && !ALLOWED_MIME.test(mime)) return fail("bad_request", 400, { detail: "unsupported_audio" });
  if (file.size > MAX_AUDIO_BYTES) return fail("payload_too_large", 413);
  if (clientEpoch !== session.epoch) return fail("stale_epoch", 409, { epoch: session.epoch });
  if (session.recentTurnIds.includes(turnId)) return fail("duplicate_turn", 409);
  const audio = Buffer.from(await file.arrayBuffer());
  let context;
  try {
    context = openContext(session, typeof sealed === "string" && sealed !== "" ? sealed : null);
  } catch (e) {
    if (e instanceof ContextError) return fail("bad_request", 400, { detail: "context_rejected" });
    throw e;
  }
  if (!(await acquireTurnLock(session.id))) return fail("turn_in_progress", 409);
  const providers = getProviders();
  const { budget, memoryFacts, allowedPhones, generationDisabled } = await turnInputs(session);
  const dims = { country: session.country, language: session.locale, channel: "voice" as const, simulated: providers.llm.simulated };
  // Test and local-demo hook: only the fake transcriber reads this field.
  const hintField = form.get("fakeTranscript");
  const hint = providers.stt.simulated && typeof hintField === "string" ? hintField.slice(0, 4000) : undefined;

  return ndjsonStream(async (send, signal) => {
    const epoch = session.epoch;
    let seq = 0;
    const emit = (obj: Record<string, unknown>) => send({ ...obj, epoch, seq: seq++ });
    const stillCurrent = async () => {
      const fresh = await authenticateGuest(bearer(req));
      return fresh.ok && fresh.session.epoch === epoch;
    };
    const started = Date.now();
    try {
      let transcript = "";
      if (audio.length > 0 || hint !== undefined) {
        const t0 = Date.now();
        try {
          const stt = await providers.stt.transcribe({ audio, mime, locale: session.locale, signal, hint });
          transcript = stt.text;
          void recordUsage(stt.usage, providers.stt.simulated);
          void recordLatency("stt", Date.now() - t0, providers.stt.simulated);
        } catch {
          if (signal.aborted) return;
          void recordMetric("provider_error", 1, dims);
          emit({ type: "stt_failed" });
          return;
        }
      }
      emit({ type: "transcript", text: transcript });
      const gen = runTurn({ session, context, userText: transcript, channel: "voice", signal, budget, memoryFacts, allowedPhones, generationDisabled });
      let audioIndex = 0;
      let firstAudioAt = 0;
      const speak = async (text: string) => {
        if (!text.trim() || signal.aborted) return;
        try {
          const tts = await providers.tts.synthesize({ text, voice: session.voice, speed: session.speed, locale: session.locale, signal });
          void recordUsage(tts.usage, providers.tts.simulated);
          // Halt queued audio if the turn was interrupted while synthesising.
          if (signal.aborted || !(await stillCurrent())) return;
          if (!firstAudioAt) {
            firstAudioAt = Date.now();
            void recordLatency("voice_first_audio", firstAudioAt - started, providers.tts.simulated);
          }
          emit({ type: "audio", index: audioIndex++, mime: tts.mime, data: tts.audio.toString("base64"), text });
        } catch {
          if (!signal.aborted) emit({ type: "tts_failed", text });
        }
      };
      for (;;) {
        const r = await gen.next();
        if (r.done) {
          session.turnCount += 1;
          session.recentTurnIds = [...session.recentTurnIds, turnId].slice(-20);
          session.seq += 1;
          // The epoch may have been bumped by an interruption; keep the newer value.
          const fresh = await authenticateGuest(bearer(req));
          if (fresh.ok) session.epoch = Math.max(session.epoch, fresh.session.epoch);
          void recordMetric("session_seconds", listeningSeconds(session), { country: session.country, language: session.locale, channel: "voice", simulated: session.simulated });
          await saveGuestSession(session);
          const exp = sessionExpiry(session);
          emit({ type: "context", context: sealContext(session, r.value.context), idleExpiresAt: exp.idleExpiresAt, hardExpiresAt: exp.hardExpiresAt });
          void recordMetric("voice_turn", 1, dims);
          break;
        }
        const ev = r.value;
        if (ev.type === "sentence") {
          await speak(ev.text);
        } else if (ev.type === "final") {
          // Reviewed responses arrive only as a final event: synthesise them here.
          if (ev.source === "reviewed" && ev.text && !ev.stop) await speak(ev.text);
          else if (ev.reviewedKey === "output_blocked" && ev.text) {
            const tail = ev.text.split(/(?<=[.!?])\s+/).slice(-2).join(" ");
            await speak(tail);
          }
          emit({ ...ev });
        } else if (ev.type !== "delta") {
          emit({ ...ev });
        }
      }
    } catch {
      if (!signal.aborted) {
        logEvent("error", "voice_turn_failed", { channel: "voice" });
        void recordMetric("technical_error", 1, dims);
        emit({ type: "error", code: "internal" });
      }
    } finally {
      await releaseTurnLock(session.id);
    }
  }, req.signal);
}
