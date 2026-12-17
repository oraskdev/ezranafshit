import { z } from "zod";
import { runTurn } from "@/conversation/engine";
import { turnInputs } from "@/conversation/turn-route";
import { fail, logEvent, ndjsonStream, readJson, requireGuest, sameOrigin } from "@/lib/http";
import { recordMetric } from "@/reporting/metrics";
import { RATE_RULES, rateLimit } from "@/security/ratelimit";
import { ContextError, openContext, sealContext } from "@/session/context";
import { acquireTurnLock, listeningSeconds, releaseTurnLock } from "@/session/service";
import { saveGuestSession, sessionExpiry } from "@/session/store";

export const dynamic = "force-dynamic";

const schema = z.object({
  text: z.string().max(8000),
  context: z.string().max(200_000).nullable(),
  turnId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/),
});

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  const rl = await rateLimit(RATE_RULES.turn, session.id);
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  if (session.recentTurnIds.includes(body.data.turnId)) return fail("duplicate_turn", 409);
  let context;
  try {
    context = openContext(session, body.data.context);
  } catch (e) {
    if (e instanceof ContextError) return fail("bad_request", 400, { detail: "context_rejected" });
    throw e;
  }
  if (!(await acquireTurnLock(session.id))) return fail("turn_in_progress", 409);
  const { budget, memoryFacts, allowedPhones, generationDisabled } = await turnInputs(session);

  return ndjsonStream(async (send, signal) => {
    const epoch = session.epoch;
    try {
      const gen = runTurn({ session, context, userText: body.data.text, channel: "text", signal, budget, memoryFacts, allowedPhones, generationDisabled });
      for (;;) {
        const r = await gen.next();
        if (r.done) {
          session.turnCount += 1;
          session.recentTurnIds = [...session.recentTurnIds, body.data.turnId].slice(-20);
          session.seq += 1;
          void recordMetric("session_seconds", listeningSeconds(session), { country: session.country, language: session.locale, channel: "text", simulated: session.simulated });
          await saveGuestSession(session);
          const exp = sessionExpiry(session);
          send({ type: "context", context: sealContext(session, r.value.context), seq: session.seq, epoch, idleExpiresAt: exp.idleExpiresAt, hardExpiresAt: exp.hardExpiresAt });
          void recordMetric("turn", 1, { country: session.country, language: session.locale, channel: "text", simulated: session.simulated });
          break;
        }
        if (r.value.type === "sentence") continue;
        send({ ...r.value, epoch });
      }
    } catch {
      if (!signal.aborted) {
        logEvent("error", "chat_turn_failed", { channel: "text" });
        void recordMetric("technical_error", 1, { country: session.country, language: session.locale, channel: "text" });
        send({ type: "error", code: "internal", epoch });
      }
    } finally {
      await releaseTurnLock(session.id);
    }
  }, req.signal);
}
