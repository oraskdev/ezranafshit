import { ADMIN_COOKIE, adminLogout } from "@/admin/auth";
import { cookieValue, fail, json, sameOrigin, setCookie } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const token = cookieValue(req, ADMIN_COOKIE);
  if (token) await adminLogout(token);
  return json({ ok: true }, { headers: { "set-cookie": setCookie(ADMIN_COOKIE, "", { maxAgeSec: 0 }) } });
}
