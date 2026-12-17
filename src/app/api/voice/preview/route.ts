import { z } from "zod";
import { getFlags } from "@/config/flags";
import { fail, readJson, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";
import { VOICE_IDS, type VoiceId } from "@/providers/types";
import { admit } from "@/reporting/budget";
import { recordUsage } from "@/reporting/metrics";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";

const SAMPLE: Record<string, string> = {
  he: "שלום, אני כאן כדי להקשיב. אפשר לדבר איתי על מה שעובר עליך.",
  en: "Hello, I'm here to listen. You can talk to me about whatever you're going through.",
  ar: "مرحباً، أنا هنا لأصغي. يمكنك أن تحدثني عما تمر به.",
  ru: "Здравствуйте, я здесь, чтобы слушать. Можно рассказать мне о том, что происходит.",
};
const schema = z.object({ voice: z.enum(VOICE_IDS as [string, ...string[]]), locale: z.enum(["he", "en", "ar", "ru"]), speed: z.number().min(0.7).max(1.5).default(1) });

/** Voice preview: a fixed sample sentence, so no user content is involved. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const flags = await getFlags();
  if (!flags.voice || flags.outage_mode) return fail("voice_disabled", 503);
  const rl = await rateLimit({ name: "voice_preview", limit: 12, windowSec: 600 }, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429);
  void RATE_RULES;
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  const admission = await admit("new_voice_session", false);
  if (!admission.allowed) return fail("budget_exhausted", 503);
  const providers = getProviders();
  try {
    const out = await providers.tts.synthesize({ text: SAMPLE[body.data.locale]!, voice: body.data.voice as VoiceId, speed: body.data.speed, locale: body.data.locale, signal: AbortSignal.timeout(15_000) });
    void recordUsage(out.usage, providers.tts.simulated);
    return new Response(new Uint8Array(out.audio), { headers: { "content-type": out.mime, "cache-control": "no-store", "x-simulated": String(providers.tts.simulated) } });
  } catch {
    return fail("unavailable", 503);
  }
}
