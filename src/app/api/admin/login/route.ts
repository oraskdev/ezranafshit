import { z } from "zod";
import { ADMIN_COOKIE, ADMIN_SESSION_HOURS, adminLogin } from "@/admin/auth";
import { fail, json, readJson, sameOrigin, setCookie } from "@/lib/http";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({ email: z.string().min(3).max(200), password: z.string().min(1).max(200) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit(RATE_RULES.adminLogin, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });
  const body = await readJson(req, schema, 2000);
  if (!body.ok) return body.response;
  const result = await adminLogin(body.data.email, body.data.password);
  // One generic answer for every failure, so the form cannot be used to probe accounts.
  if (!result.ok) return fail("unauthenticated", 401);
  return json({ next: result.mfaPending ? "totp" : "done", enroll: result.enroll }, { headers: { "set-cookie": setCookie(ADMIN_COOKIE, result.token, { maxAgeSec: ADMIN_SESSION_HOURS * 3600 }) } });
}
