import { getFlags } from "@/config/flags";
import { runTurn } from "@/conversation/engine";
import { turnInputs } from "@/conversation/turn-route";
import { fail, logEvent, ndjsonStream, requireGuest, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";
import { recordLatency, recordMetric, recordUsage } from "@/reporting/metrics";
import { RATE_RULES, rateLimit } from "@/security/ratelimit";
import { ContextError, openContext, sealContext } from "@/session/context";
import { acquireOwnedTurnLock, commitTurn, listeningSeconds, releaseOwnedTurnLock } from "@/session/service";
import { loadGuestSession, sessionExpiry } from "@/session/store";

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
  const lockToken = await acquireOwnedTurnLock(session.id);
  if (!lockToken) return fail("turn_in_progress", 409);
  const providers = getProviders();
  const { budget, memoryFacts, allowedPhones, generationDisabled } = await turnInputs(session);
  const dims = { country: session.country, language: session.locale, channel: "voice" as const, simulated: providers.llm.simulated };
  // Test and local-demo hook: only the fake transcriber reads this field.
  const hintField = form.get("fakeTranscript");
  const wantsPcm = form.get("pcm") === "1";
  const hint = providers.stt.simulated && typeof hintField === "string" ? hintField.slice(0, 4000) : undefined;

  return ndjsonStream(async (send, signal) => {
    const epoch = session.epoch;
    let seq = 0;
    const emit = (obj: Record<string, unknown>) => send({ ...obj, epoch, seq: seq++ });
    const stillCurrent = async () => {
      const fresh = await loadGuestSession(session.id);
      const ok = fresh !== null && fresh.epoch === epoch;
      return ok;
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
      const markFirstAudio = () => {
        if (firstAudioAt) return;
        firstAudioAt = Date.now();
        void recordLatency("voice_first_audio", firstAudioAt - started, providers.tts.simulated);
      };
      /**
       * Synthesis of every sentence starts the moment the sentence passes the output screen, so sentences
       * are prepared in parallel. Audio is still emitted strictly in sentence order through `chain`.
       * A client that can play raw PCM gets it as it is produced (first sound well before the sentence is
       * fully synthesised); other clients get one complete clip per sentence.
       */
      let chain: Promise<void> = Promise.resolve();
      const speak = (text: string): Promise<void> => {
        if (!text.trim() || signal.aborted) return chain;
        if (wantsPcm && providers.tts.synthesizeStream) {
          const pending = providers.tts.synthesizeStream({ text, voice: session.voice, speed: session.speed, locale: session.locale, signal });
          pending.catch(() => undefined);
          chain = chain.then(async () => {
            try {
              const stream = await pending;
              void recordUsage(stream.usage, providers.tts.simulated);
              if (signal.aborted || !(await stillCurrent())) return;
              const index = audioIndex++;
              let carry: Uint8Array | null = null;
              let sent = 0;
              for await (const part of stream.chunks) {
                if (signal.aborted) return;
                // Keep 16-bit samples whole: an odd trailing byte waits for the next chunk.
                let bytes: Uint8Array = carry ? Buffer.concat([carry, part]) : part;
                carry = null;
                if (bytes.length % 2 === 1) {
                  carry = bytes.subarray(bytes.length - 1);
                  bytes = bytes.subarray(0, bytes.length - 1);
                }
                if (bytes.length === 0) continue;
                markFirstAudio();
                emit({ type: "audio_chunk", index, rate: stream.sampleRate, data: Buffer.from(bytes).toString("base64"), ...(sent === 0 ? { text } : {}) });
                sent += bytes.length;
              }
              if (sent > 0) emit({ type: "audio_end", index });
              else emit({ type: "tts_failed", text });
            } catch {
              if (!signal.aborted) emit({ type: "tts_failed", text });
            }
          });
          return chain;
        }
        const pending = providers.tts.synthesize({ text, voice: session.voice, speed: session.speed, locale: session.locale, signal });
        pending.catch(() => undefined);
        chain = chain.then(async () => {
          try {
            const tts = await pending;
            void recordUsage(tts.usage, providers.tts.simulated);
            // Halt queued audio if the turn was interrupted while synthesising.
            if (signal.aborted || !(await stillCurrent())) return;
            markFirstAudio();
            emit({ type: "audio", index: audioIndex++, mime: tts.mime, data: tts.audio.toString("base64"), text });
          } catch {
            if (!signal.aborted) emit({ type: "tts_failed", text });
          }
        });
        return chain;
      };
      for (;;) {
        const r = await gen.next();
        if (r.done) {
          await chain;
          void recordMetric("session_seconds", listeningSeconds(session), dims);
          const committed = await commitTurn(session, epoch, turnId);
          if (committed) {
            const exp = sessionExpiry(committed.stored);
            emit({ type: "context", context: sealContext(committed.stored, r.value.context), idleExpiresAt: exp.idleExpiresAt, hardExpiresAt: exp.hardExpiresAt });
          }
          void recordMetric("voice_turn", 1, dims);
          break;
        }
        const ev = r.value;
        if (ev.type === "sentence") {
          void speak(ev.text);
        } else if (ev.type === "final") {
          // Reviewed responses arrive only as a final event: synthesise them here.
          if (ev.source === "reviewed" && ev.text && !ev.stop) void speak(ev.text);
          else if (ev.reviewedKey === "output_blocked" && ev.appended) void speak(ev.appended);
          await chain;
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
      await releaseOwnedTurnLock(session.id, lockToken);
    }
  }, req.signal);
}
