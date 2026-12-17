import { z } from "zod";
import { fail, json, readJson, requireGuest, sameOrigin } from "@/lib/http";
import { getProviders } from "@/providers";
import { recordUsage } from "@/reporting/metrics";
import { clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const n = z.number().int().min(0).max(200_000);
const schema = z.object({ audioIn: n, audioOut: n, textIn: n, textOut: n });

/**
 * Token usage of a live call, as the speech model reported it to the caller's browser.
 * The browser talks to the model directly, so these figures are CLIENT-REPORTED ESTIMATES: they feed the
 * spend meter and the monthly cap, and the provider's invoice remains the authority. Each report is
 * bounded, and the reports of one client are rate limited.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const rl = await rateLimit({ name: "realtime_usage", limit: 60, windowSec: 60 }, clientKey(req.headers));
  if (!rl.ok) return json({ ok: true });
  const body = await readJson(req, schema, 1000);
  if (!body.ok) return body.response;
  const p = getProviders().realtime;
  await recordUsage(
    [
      { provider: p.id, unit: "realtime_audio_input_tokens", quantity: body.data.audioIn },
      { provider: p.id, unit: "realtime_audio_output_tokens", quantity: body.data.audioOut },
      { provider: p.id, unit: "realtime_text_input_tokens", quantity: body.data.textIn },
      { provider: p.id, unit: "realtime_text_output_tokens", quantity: body.data.textOut },
    ],
    p.simulated,
  );
  return json({ ok: true });
}
