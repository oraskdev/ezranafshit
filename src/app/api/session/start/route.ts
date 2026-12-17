import { ACCOUNT_COOKIE, accountFromToken } from "@/consent/accounts";
import { cookieValue, fail, json, readJson, sameOrigin } from "@/lib/http";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";
import { sessionExpiry } from "@/session/store";
import { startSchema, startSession } from "@/session/service";
import { sealContext, emptyContext } from "@/session/context";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit(RATE_RULES.sessionStart, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });
  const body = await readJson(req, startSchema);
  if (!body.ok) return body.response;
  let accountId: string | null = null;
  try {
    accountId = (await accountFromToken(cookieValue(req, ACCOUNT_COOKIE)))?.id ?? null;
  } catch {
    accountId = null;
  }
  const result = await startSession(body.data, accountId);
  if (!result.ok) return fail(result.code, result.status);
  const exp = sessionExpiry(result.session);
  return json({
    credential: result.credential,
    context: sealContext(result.session, emptyContext()),
    epoch: result.session.epoch,
    idleExpiresAt: exp.idleExpiresAt,
    hardExpiresAt: exp.hardExpiresAt,
    simulated: result.simulated,
    preferEconomy: result.preferEconomy,
    memoryActive: accountId !== null,
  });
}
