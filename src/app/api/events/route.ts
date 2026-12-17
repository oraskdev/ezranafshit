import { z } from "zod";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { recordMetric } from "@/reporting/metrics";
import { clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";

const schema = z.object({
  type: z.enum(["help_page_view", "help_click", "quick_exit", "disconnect"]),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  language: z.enum(["he", "en", "ar", "ru"]).optional(),
  channel: z.enum(["text", "voice", "none"]).optional(),
});

/** Anonymous aggregate counters only. No identifiers, no content, nothing tied to a session. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit({ name: "events", limit: 60, windowSec: 60 }, clientKey(req.headers));
  if (!rl.ok) return json({ ok: true });
  const body = await readJson(req, schema, 2000);
  if (!body.ok) return body.response;
  void recordMetric(body.data.type, 1, { country: body.data.country, language: body.data.language, channel: body.data.channel });
  return json({ ok: true });
}
