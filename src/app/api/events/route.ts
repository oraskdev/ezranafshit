import { z } from "zod";
import { cookieValue, fail, json, readJson, sameOrigin } from "@/lib/http";
import { ADMIN_COOKIE } from "@/admin/auth";
import { NO_COUNT_COOKIE } from "@/reporting/traffic";
import { recordMetric } from "@/reporting/metrics";
import { recordPageView } from "@/reporting/traffic";
import { getEnv } from "@/config/env";
import { clientAddress, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";

const pageView = z.object({
  type: z.literal("page_view"),
  path: z.string().min(1).max(200),
  /** Host of the referring page only (never its path or query), as the browser reports it. */
  ref: z.string().max(100).optional(),
  utm: z.string().max(60).optional(),
  language: z.enum(["he", "en", "ar", "ru"]).optional(),
});
const schema = z.object({
  type: z.enum(["help_page_view", "help_click", "quick_exit", "disconnect", "output_blocked"]),
  country: z.string().regex(/^[A-Z]{2}$/).optional(),
  language: z.enum(["he", "en", "ar", "ru"]).optional(),
  channel: z.enum(["text", "voice", "none"]).optional(),
});

/** Anonymous aggregate counters only. No identifiers, no content, nothing tied to a session. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit({ name: "events", limit: 90, windowSec: 60 }, clientKey(req.headers));
  if (!rl.ok) return json({ ok: true });
  const body = await readJson(req, z.union([pageView, schema]), 2000);
  if (!body.ok) return body.response;
  if (body.data.type === "page_view") {
    const d = body.data;
    // The site's own operators are not visitors: a browser that signed in to the console is never counted.
    if (cookieValue(req, ADMIN_COOKIE) || cookieValue(req, NO_COUNT_COOKIE) === "1") return json({ ok: true });
    await recordPageView({ path: d.path, referrerHost: d.ref ?? null, utmSource: d.utm ?? null, locale: d.language ?? "he", ownHost: new URL(getEnv().APP_BASE_URL).host, address: clientAddress(req.headers), userAgent: req.headers.get("user-agent") });
    return json({ ok: true });
  }
  void recordMetric(body.data.type, 1, { country: body.data.country, language: body.data.language, channel: body.data.channel });
  return json({ ok: true });
}
