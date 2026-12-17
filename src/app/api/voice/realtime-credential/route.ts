import { getEnv } from "@/config/env";
import { getFlags } from "@/config/flags";
import { buildRealtimeInstructions } from "@/conversation/prompts";
import { turnInputs } from "@/conversation/turn-route";
import { fail, json, requireGuest, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";
import { decideAdmission } from "@/reporting/budget";
import { reviewedResponse } from "@/safety/responses";
import { clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";

/**
 * Short-lived credential for a live speech-to-speech call (the browser connects to the speech model directly).
 *
 * In this mode the model's words are heard as they are produced. They cannot be held back and screened
 * sentence by sentence as in the default voice path, so the safeguards are different: every reply is released
 * only after the safety gate read what the caller said (`/api/voice/realtime-turn`), reviewed texts replace
 * open generation exactly as elsewhere, and the browser screens the live transcript of the model's speech
 * and cuts it off. This mode therefore stays switched off by default and is refused in production until the
 * safety reviewers approve it.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const { session } = auth;
  const flags = await getFlags();
  if (!flags.realtime_voice || !flags.voice || getEnv().APP_ENV === "production") return fail("feature_disabled", 403, { detail: "realtime_voice_not_enabled" });
  // A person who said they are a minor gets the reviewed transition, never open-ended generation.
  if (session.safety.minor) return fail("feature_disabled", 403, { detail: "realtime_voice_unavailable_for_this_session" });
  const rl = await rateLimit({ name: "realtime_credential", limit: 6, windowSec: 60 }, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429);
  const { budget, memoryFacts, allowedPhones, generationDisabled } = await turnInputs(session);
  if (generationDisabled) return fail("unavailable", 503, { detail: "outage_mode" });
  if (budget && !decideAdmission(budget, "voice_turn", session.safety.state >= 2).allowed) return fail("budget_exhausted", 503);
  const providers = getProviders();
  try {
    const cred = await providers.realtime.mintCredential({
      instructions: buildRealtimeInstructions({ style: session.style, safetyState: session.safety.state, locale: session.locale, voice: session.voice, memoryFacts }),
      voice: session.voice,
      locale: session.locale,
      signal: AbortSignal.timeout(10_000),
    });
    return json({
      ...cred,
      simulated: providers.realtime.simulated,
      allowedPhones,
      // Reviewed lines the browser speaks when it had to cut the model off.
      fallbacks: Object.fromEntries((["output_blocked", "blocked_identity", "blocked_diagnosis", "blocked_medication", "ai_unavailable"] as const).map((k) => [k, reviewedResponse(k, session.locale)])),
    });
  } catch {
    return fail("unavailable", 503);
  }
}
