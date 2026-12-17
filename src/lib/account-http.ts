import { ACCOUNT_COOKIE, accountFromToken, type Account } from "@/consent/accounts";
import { cookieValue, fail } from "@/lib/http";

export async function requireAccount(req: Request): Promise<{ ok: true; account: Account; token: string } | { ok: false; response: Response }> {
  const token = cookieValue(req, ACCOUNT_COOKIE);
  const account = await accountFromToken(token);
  if (!account || !token) return { ok: false, response: fail("unauthenticated", 401) };
  return { ok: true, account, token };
}
