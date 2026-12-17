import { z } from "zod";
import { ADMIN_COOKIE, adminFromToken, adminReauth } from "@/admin/auth";
import { cookieValue, fail, json, readJson, sameOrigin } from "@/lib/http";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({ password: z.string().min(1).max(200), code: z.string().regex(/^\d{6}$/) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit(RATE_RULES.adminLogin, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429);
  const identity = await adminFromToken(cookieValue(req, ADMIN_COOKIE));
  if (!identity || !identity.mfaPassed) return fail("unauthenticated", 401);
  const body = await readJson(req, schema, 1000);
  if (!body.ok) return body.response;
  if (!(await adminReauth(identity, body.data.password, body.data.code))) return fail("unauthenticated", 401);
  return json({ ok: true });
}
