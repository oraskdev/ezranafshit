import { getEnv } from "@/config/env";
import { getFlags } from "@/config/flags";
import { buildSystemPrompt } from "@/conversation/prompts";
import { fail, json, requireGuest, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";

export const dynamic = "force-dynamic";

/**
 * Short-lived credential for the native realtime (speech-to-speech) path.
 * That path cannot screen audio before it is heard, so it is restricted to synthetic
 * testing: off by default, impossible in production, and refused for any session whose
 * safety state is elevated.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const flags = await getFlags();
  if (!flags.realtime_voice || getEnv().APP_ENV === "production") return fail("feature_disabled", 403, { detail: "realtime_voice_restricted_to_synthetic_testing" });
  if (auth.session.safety.state >= 1 || auth.session.safety.minor) return fail("feature_disabled", 403, { detail: "realtime_voice_unavailable_for_this_session" });
  try {
    const cred = await getProviders().realtime.mintCredential({
      instructions: buildSystemPrompt({ channel: "voice", style: auth.session.style, safetyState: 0, locale: auth.session.locale }),
      voice: auth.session.voice,
      signal: AbortSignal.timeout(10_000),
    });
    return json({ ...cred, simulated: getProviders().realtime.simulated, syntheticTestingOnly: true });
  } catch {
    return fail("unavailable", 503);
  }
}
