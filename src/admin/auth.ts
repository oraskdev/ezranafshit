import { getEnv } from "@/config/env";
import { getDb, type Queryable } from "@/db";
import { decryptField, encryptField, hashPassword, hashToken, newTotpSecret, randomToken, verifyPassword, verifyTotp } from "@/security/crypto";
import { brand } from "@/config/brand";
import { audit } from "./audit";

/**
 * Admin identity. Roles are enforced on the server for every page and action.
 * There are no default accounts: admins are created by CLI only, and TOTP is mandatory.
 */
export const ADMIN_COOKIE = "hfy_admin";
export const ADMIN_SESSION_HOURS = 8;
export const REAUTH_WINDOW_MS = 5 * 60_000;
export const MAX_FAILED = 5;
export const LOCK_MINUTES = 15;

export const ROLES = ["owner", "operations", "finance", "content_reviewer", "safety_reviewer", "auditor"] as const;
export type Role = (typeof ROLES)[number];

export type Permission =
  | "view_dashboard"
  | "export_csv"
  | "view_finance"
  | "manage_finance"
  | "manage_budget"
  | "manage_flags"
  | "manage_incidents"
  | "review_content"
  | "review_resources"
  | "review_prompts"
  | "approve_country"
  | "approve_release"
  | "view_audit"
  | "manage_admins";

const ALL: Permission[] = ["view_dashboard", "export_csv", "view_finance", "manage_finance", "manage_budget", "manage_flags", "manage_incidents", "review_content", "review_resources", "review_prompts", "approve_country", "approve_release", "view_audit", "manage_admins"];

export const ROLE_PERMISSIONS: Record<Role, Permission[]> = {
  owner: ALL,
  operations: ["view_dashboard", "export_csv", "manage_flags", "manage_incidents"],
  finance: ["view_dashboard", "export_csv", "view_finance", "manage_finance", "manage_budget"],
  content_reviewer: ["view_dashboard", "review_content"],
  safety_reviewer: ["view_dashboard", "review_resources", "review_prompts"],
  auditor: ["view_dashboard", "export_csv", "view_finance", "view_audit"],
};

/** Actions that require a fresh password + TOTP confirmation. */
export const SENSITIVE: Permission[] = ["manage_flags", "manage_budget", "manage_finance", "approve_country", "approve_release", "manage_admins", "review_resources", "review_prompts"];

export function can(role: Role, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

export interface AdminIdentity {
  id: string;
  email: string;
  role: Role;
  sessionId: string;
  mfaPassed: boolean;
  reauthAt: number | null;
}

/** A password alone never opens the console: a six-digit authenticator code is always required as well. */
export const ADMIN_PASSWORD_MIN = 12;

function otpauthUrl(email: string, secret: string): string {
  const label = encodeURIComponent(`${brand.nameEn} admin:${email}`);
  return `otpauth://totp/${label}?secret=${secret}&issuer=${encodeURIComponent(brand.nameEn)}&digits=6&period=30`;
}

/** False only where the operator set ADMIN_MFA_REQUIRED=false. Production refuses to start in that state. */
export function adminMfaRequired(): boolean {
  return getEnv().ADMIN_MFA_REQUIRED;
}

export interface TotpEnrollment {
  secret: string;
  otpauthUrl: string;
}

export async function createAdmin(email: string, password: string, role: Role, q?: Queryable): Promise<{ id: string; totpSecret: string; otpauthUrl: string }> {
  const db = q ?? (await getDb());
  if (!ROLES.includes(role)) throw new Error("invalid role");
  if (password.length < ADMIN_PASSWORD_MIN) throw new Error(`admin password must be at least ${ADMIN_PASSWORD_MIN} characters`);
  const norm = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(norm)) throw new Error("invalid e-mail");
  const secret = newTotpSecret();
  const r = await db.query<{ id: string }>("INSERT INTO admin_users (email, password_hash, totp_secret_enc, totp_confirmed, role) VALUES ($1,$2,$3,false,$4) RETURNING id", [
    norm,
    await hashPassword(password),
    encryptField(secret, `admin-totp:${norm}`),
    role,
  ]);
  await audit({ actor: "cli", actorRole: "system", action: "admin.create", target: norm, detail: { role } }, db);
  return { id: r.rows[0]!.id, totpSecret: secret, otpauthUrl: otpauthUrl(norm, secret) };
}

export type LoginFailure = "invalid_credentials" | "locked" | "disabled";

/**
 * Step 1: password. Returns a session that is useless until the TOTP step passes.
 * `enroll` is set only until the first successful code: the authenticator key is shown in the browser
 * after a correct password, so it never has to travel by e-mail, chat or a terminal.
 */
export async function adminLogin(email: string, password: string, q?: Queryable): Promise<{ ok: true; token: string; expiresAt: Date; enroll: TotpEnrollment | null; mfaPending: boolean } | { ok: false; reason: LoginFailure }> {
  const db = q ?? (await getDb());
  const norm = email.trim().toLowerCase();
  const r = await db.query<{ id: string; password_hash: string; status: string; failed_attempts: number; locked_until: string | null; role: Role; totp_confirmed: boolean; totp_secret_enc: string | null }>(
    "SELECT id, password_hash, status, failed_attempts, locked_until, role, totp_confirmed, totp_secret_enc FROM admin_users WHERE email = $1",
    [norm],
  );
  const user = r.rows[0];
  if (!user) {
    await hashPassword(password); // equalise timing
    return { ok: false, reason: "invalid_credentials" };
  }
  if (user.status !== "active") return { ok: false, reason: "disabled" };
  if (user.locked_until && new Date(user.locked_until).getTime() > Date.now()) return { ok: false, reason: "locked" };
  if (!(await verifyPassword(password, user.password_hash))) {
    const failed = user.failed_attempts + 1;
    await db.query("UPDATE admin_users SET failed_attempts = $1::int, locked_until = CASE WHEN $1::int >= $2::int THEN now() + ($3::text || ' minutes')::interval ELSE locked_until END WHERE id = $4", [failed, MAX_FAILED, String(LOCK_MINUTES), user.id]);
    await audit({ actor: norm, actorRole: user.role, action: "admin.login_failed", detail: { failed } }, db);
    return { ok: false, reason: failed >= MAX_FAILED ? "locked" : "invalid_credentials" };
  }
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + ADMIN_SESSION_HOURS * 3_600_000);
  if (!adminMfaRequired()) {
    // The operator switched the second factor off for this environment: the password alone signs in.
    await db.query("INSERT INTO admin_sessions (admin_id, token_hash, expires_at, mfa_passed, reauth_at) VALUES ($1,$2,$3,true,now())", [user.id, hashToken(token), expiresAt.toISOString()]);
    await db.query("UPDATE admin_users SET failed_attempts = 0, locked_until = NULL, last_login_at = now() WHERE id = $1", [user.id]);
    await audit({ actor: norm, actorRole: user.role, action: "admin.login", detail: { second_factor: false } }, db);
    return { ok: true, token, expiresAt, enroll: null, mfaPending: false };
  }
  await db.query("INSERT INTO admin_sessions (admin_id, token_hash, expires_at) VALUES ($1,$2,$3)", [user.id, hashToken(token), expiresAt.toISOString()]);
  let enroll: TotpEnrollment | null = null;
  if (!user.totp_confirmed && user.totp_secret_enc) {
    const secret = decryptField(user.totp_secret_enc, `admin-totp:${norm}`);
    enroll = { secret, otpauthUrl: otpauthUrl(norm, secret) };
    await audit({ actor: norm, actorRole: user.role, action: "admin.totp_setup_shown" }, db);
  }
  return { ok: true, token, expiresAt, enroll, mfaPending: true };
}

async function totpSecretFor(db: Queryable, adminId: string): Promise<{ secret: string; email: string; role: Role } | null> {
  const r = await db.query<{ email: string; totp_secret_enc: string | null; role: Role }>("SELECT email, totp_secret_enc, role FROM admin_users WHERE id = $1 AND status = 'active'", [adminId]);
  const row = r.rows[0];
  if (!row?.totp_secret_enc) return null;
  return { secret: decryptField(row.totp_secret_enc, `admin-totp:${row.email}`), email: row.email, role: row.role };
}

/** Step 2: TOTP. Marks the session as MFA-passed. */
export async function adminVerifyTotp(token: string, code: string, q?: Queryable): Promise<boolean> {
  const db = q ?? (await getDb());
  const s = await db.query<{ id: string; admin_id: string }>("SELECT id, admin_id FROM admin_sessions WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > now()", [hashToken(token)]);
  const session = s.rows[0];
  if (!session) return false;
  const lock = await db.query<{ locked: boolean }>("SELECT (locked_until IS NOT NULL AND locked_until > now()) AS locked FROM admin_users WHERE id = $1", [session.admin_id]);
  if (lock.rows[0]?.locked) return false;
  const t = await totpSecretFor(db, session.admin_id);
  if (!t || !verifyTotp(t.secret, code)) {
    const r = await db.query<{ failed_attempts: number }>(
      "UPDATE admin_users SET failed_attempts = failed_attempts + 1, locked_until = CASE WHEN failed_attempts + 1 >= $1::int THEN now() + ($2::text || ' minutes')::interval ELSE locked_until END WHERE id = $3 RETURNING failed_attempts",
      [MAX_FAILED, String(LOCK_MINUTES), session.admin_id],
    );
    // Too many wrong codes: the half-authenticated session is useless from here on.
    if ((r.rows[0]?.failed_attempts ?? 0) >= MAX_FAILED) await db.query("UPDATE admin_sessions SET revoked_at = now() WHERE id = $1", [session.id]);
    return false;
  }
  await db.query("UPDATE admin_sessions SET mfa_passed = true, reauth_at = now() WHERE id = $1", [session.id]);
  await db.query("UPDATE admin_users SET failed_attempts = 0, locked_until = NULL, totp_confirmed = true, last_login_at = now() WHERE id = $1", [session.admin_id]);
  await audit({ actor: t.email, actorRole: t.role, action: "admin.login" }, db);
  return true;
}

export async function adminFromToken(token: string | null | undefined, q?: Queryable): Promise<AdminIdentity | null> {
  if (!token || token.length > 100) return null;
  const db = q ?? (await getDb());
  const r = await db.query<{ sid: string; mfa_passed: boolean; reauth_at: string | null; id: string; email: string; role: Role }>(
    `SELECT s.id AS sid, s.mfa_passed, s.reauth_at, u.id, u.email, u.role FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND u.status = 'active'`,
    [hashToken(token)],
  );
  const row = r.rows[0];
  if (!row) return null;
  return { id: row.id, email: row.email, role: row.role, sessionId: row.sid, mfaPassed: row.mfa_passed, reauthAt: row.reauth_at ? new Date(row.reauth_at).getTime() : null };
}

/** Fresh confirmation (password + TOTP) before a sensitive change. */
export async function adminReauth(identity: AdminIdentity, password: string, code: string, q?: Queryable): Promise<boolean> {
  const db = q ?? (await getDb());
  const r = await db.query<{ password_hash: string }>("SELECT password_hash FROM admin_users WHERE id = $1", [identity.id]);
  const mfa = adminMfaRequired();
  const t = mfa ? await totpSecretFor(db, identity.id) : null;
  if (!r.rows[0] || (mfa && !t)) return false;
  if (!(await verifyPassword(password, r.rows[0].password_hash)) || (mfa && !verifyTotp(t!.secret, code))) {
    await db.query("UPDATE admin_users SET failed_attempts = failed_attempts + 1, locked_until = CASE WHEN failed_attempts + 1 >= $1::int THEN now() + ($2::text || ' minutes')::interval ELSE locked_until END WHERE id = $3", [MAX_FAILED, String(LOCK_MINUTES), identity.id]);
    await audit({ actor: identity.email, actorRole: identity.role, action: "admin.reauth_failed" }, db);
    return false;
  }
  await db.query("UPDATE admin_users SET failed_attempts = 0 WHERE id = $1", [identity.id]);
  await db.query("UPDATE admin_sessions SET reauth_at = now() WHERE id = $1", [identity.sessionId]);
  return true;
}

export async function adminLogout(token: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  await db.query("UPDATE admin_sessions SET revoked_at = now() WHERE token_hash = $1", [hashToken(token)]);
}

export type AccessDenied = "unauthenticated" | "mfa_required" | "forbidden" | "reauth_required";

/** Single authorisation gate used by every admin page and action. */
export function authorize(identity: AdminIdentity | null, permission: Permission, opts: { sensitive?: boolean; now?: number } = {}): { ok: true; identity: AdminIdentity } | { ok: false; reason: AccessDenied } {
  if (!identity) return { ok: false, reason: "unauthenticated" };
  if (!identity.mfaPassed) return { ok: false, reason: "mfa_required" };
  if (!can(identity.role, permission)) return { ok: false, reason: "forbidden" };
  const sensitive = opts.sensitive ?? SENSITIVE.includes(permission);
  if (sensitive && (!identity.reauthAt || (opts.now ?? Date.now()) - identity.reauthAt > REAUTH_WINDOW_MS)) return { ok: false, reason: "reauth_required" };
  return { ok: true, identity };
}
