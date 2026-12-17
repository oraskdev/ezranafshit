import { ACCOUNT_COOKIE, revokeAccountSession } from "@/consent/accounts";
import { cookieValue, fail, json, sameOrigin, setCookie } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const token = cookieValue(req, ACCOUNT_COOKIE);
  if (token) await revokeAccountSession(token);
  return json({ ok: true }, { headers: { "set-cookie": setCookie(ACCOUNT_COOKIE, "", { maxAgeSec: 0 }) } });
}
