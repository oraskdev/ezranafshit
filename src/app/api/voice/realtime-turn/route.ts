import { z } from "zod";
import { getEnv } from "@/config/env";
import { getFlags } from "@/config/flags";
import { buildRealtimeInstructions } from "@/conversation/prompts";
import { gateRealtimeTurn } from "@/conversation/realtime-gate";
import { turnInputs } from "@/conversation/turn-route";
import { fail, ndjsonStream, readJson, requireGuest, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";
import { decideAdmission } from "@/reporting/budget";
import { recordMetric, recordUsage } from "@/reporting/metrics";
import { reviewedResponse } from "@/safety/responses";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";
import { commitTurn, listeningSeconds } from "@/session/service";

export const dynamic = "force-dynamic";
const schema = z.object({ text: z.string().max(8000), turnId: z.string().regex(/^[A-Za-z0-9_-]{8,64}$/) });

/**
 * Safety gate for one caller turn of a live call. The body is the transcript of what the caller just said;
 * it is assessed and dropped, never stored. The answer is a stream of one or two decisions (see
 * `gateRealtimeTurn`): the browser lets the speech model answer only after the first one.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const flags = await getFlags();
  if (!flags.realtime_voice || !flags.voice || getEnv().APP_ENV === "production") return fail("feature_disabled", 403);
  const rl = await rateLimit(RATE_RULES.voiceTurn, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429);
  const body = await readJson(req, schema, 20_000);
  if (!body.ok) return body.response;
  if (session.recentTurnIds.includes(body.data.turnId)) return fail("duplicate_turn", 409);
  const providers = getProviders();
  const { budget, memoryFacts, generationDisabled } = await turnInputs(session);
  const dims = { country: session.country, language: session.locale, channel: "voice" as const, simulated: providers.realtime.simulated };
  const epoch = session.epoch;

  return ndjsonStream(async (send, signal) => {
    const stateBefore = session.safety.state;
    try {
      for await (const d of gateRealtimeTurn({ session, text: body.data.text, locale: session.locale, providers, signal, onUsage: (u) => void recordUsage(u, providers.safetyEvaluator?.simulated ?? true) })) {
        let decision = d;
        // Spending cap or outage: the model may not answer. Reviewed safety texts are still spoken.
        const blocked = generationDisabled || (budget !== null && !decideAdmission(budget, "voice_turn", d.state >= 2).allowed);
        if (d.action === "free" && blocked) {
          const key = generationDisabled ? "ai_unavailable" : "budget_limited";
          if (!generationDisabled) void recordMetric("budget_denied", 1, dims);
          decision = { ...d, action: "reviewed", reviewedKey: key, text: reviewedResponse(key, session.locale), stop: true };
        }
        if (d.phase === "fast" && d.state >= 1) void recordMetric(`safety_state_${d.state}` as "safety_state_1", 1, dims);
        send({
          type: "decision",
          ...decision,
          // New standing instructions when the safety state changed, so later replies stay in the right register.
          instructions: d.state !== stateBefore ? buildRealtimeInstructions({ style: session.style, safetyState: d.state, locale: session.locale, voice: session.voice, memoryFacts }) : null,
        });
      }
    } catch {
      if (!signal.aborted) {
        // The gate itself failed: no open generation for this turn.
        void recordMetric("safety_fail_closed", 1, dims);
        send({ type: "decision", phase: "full", action: "reviewed", reviewedKey: "safety_fallback", text: reviewedResponse("safety_fallback", session.locale), state: session.safety.state, panel: "offer", minor: session.safety.minor, quickExitHint: false, stop: false, instructions: null });
      }
    } finally {
      void recordMetric("session_seconds", listeningSeconds(session), dims);
      void recordMetric("voice_turn", 1, dims);
      await commitTurn(session, epoch, body.data.turnId).catch(() => null);
    }
  }, req.signal);
}
