import { z } from "zod";
import { ACCOUNT_COOKIE, ACCOUNT_SESSION_DAYS, createAccount, issueAccountSession } from "@/consent/accounts";
import { fail, json, readJson, sameOrigin, setCookie } from "@/lib/http";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({ locale: z.enum(["he", "en", "ar", "ru"]), country: z.string().regex(/^[A-Z]{2}$/).nullable().default(null), explicit: z.literal(true) });

/** Explicit opt-in only: the body must carry `explicit: true`, set by a deliberate button press. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit(RATE_RULES.auth, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  const { account, recoveryCode } = await createAccount(body.data.locale, body.data.country);
  const session = await issueAccountSession(account.id);
  return json({ recoveryCode, createdAt: account.createdAt }, { status: 201, headers: { "set-cookie": setCookie(ACCOUNT_COOKIE, session.token, { maxAgeSec: ACCOUNT_SESSION_DAYS * 86400 }) } });
}
