import { z } from "zod";
import { ACCOUNT_COOKIE, ACCOUNT_SESSION_DAYS, loginWithRecoveryCode } from "@/consent/accounts";
import { fail, json, readJson, sameOrigin, setCookie } from "@/lib/http";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({ recoveryCode: z.string().min(10).max(60) });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit(RATE_RULES.auth, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  const result = await loginWithRecoveryCode(body.data.recoveryCode);
  if (!result) return fail("unauthenticated", 401);
  return json({ ok: true }, { headers: { "set-cookie": setCookie(ACCOUNT_COOKIE, result.token, { maxAgeSec: ACCOUNT_SESSION_DAYS * 86400 }) } });
}
