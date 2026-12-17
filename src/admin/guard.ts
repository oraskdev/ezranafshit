import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieValue, fail } from "@/lib/http";
import { ADMIN_COOKIE, adminFromToken, authorize, type AdminIdentity, type Permission } from "./auth";

/** Page guard: every admin page calls this first. Unauthenticated users are redirected; others get a 403 view. */
export async function requireAdminPage(permission: Permission): Promise<{ identity: AdminIdentity; forbidden: boolean }> {
  const token = (await cookies()).get(ADMIN_COOKIE)?.value;
  const identity = await adminFromToken(token);
  const result = authorize(identity, permission, { sensitive: false });
  if (!result.ok) {
    if (result.reason === "forbidden" && identity) return { identity, forbidden: true };
    redirect("/admin/login");
  }
  return { identity: result.identity, forbidden: false };
}

/** API guard with JSON errors. Sensitive permissions require a fresh password + TOTP confirmation. */
export async function requireAdminApi(req: Request, permission: Permission, opts: { sensitive?: boolean } = {}): Promise<{ ok: true; identity: AdminIdentity } | { ok: false; response: Response }> {
  const identity = await adminFromToken(cookieValue(req, ADMIN_COOKIE));
  const result = authorize(identity, permission, opts);
  if (result.ok) return result;
  const map = { unauthenticated: ["unauthenticated", 401], mfa_required: ["mfa_required", 401], forbidden: ["forbidden", 403], reauth_required: ["reauth_required", 403] } as const;
  const [code, status] = map[result.reason];
  return { ok: false, response: fail(code, status) };
}
