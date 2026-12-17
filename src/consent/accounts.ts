import { randomBytes } from "node:crypto";
import { getEnv } from "@/config/env";
import { getDb, type Queryable } from "@/db";
import { base32Encode, decryptField, hashPassword, hashToken, hmac, randomToken, verifyPassword } from "@/security/crypto";
import { recordMetric } from "@/reporting/metrics";

/**
 * Optional accounts. An account has no name, e-mail or phone: it is identified only by a
 * recovery code generated here and shown to the person once. A guest is never converted
 * silently; creating an account is always an explicit action.
 */
export const ACCOUNT_COOKIE = "hfy_acct";
export const ACCOUNT_SESSION_DAYS = 30;

export type ConsentKind = "ai_disclosure" | "memory" | "contacts" | "location_share";
export const CONSENT_VERSIONS: Record<ConsentKind, number> = { ai_disclosure: 1, memory: 1, contacts: 1, location_share: 1 };

export function generateRecoveryCode(): string {
  const raw = base32Encode(randomBytes(15)); // 120 bits -> 24 chars
  return raw.match(/.{1,4}/g)!.join("-");
}
export function normalizeRecoveryCode(input: string): string {
  return input.toUpperCase().replace(/[^A-Z2-7]/g, "");
}
function lookupHash(code: string): string {
  return hmac(getEnv().SESSION_SECRET!, `acct:${normalizeRecoveryCode(code)}`);
}

export interface Account {
  id: string;
  locale: string;
  country: string | null;
  createdAt: string;
}

export async function createAccount(locale: string, country: string | null, q?: Queryable): Promise<{ account: Account; recoveryCode: string }> {
  const db = q ?? (await getDb());
  const recoveryCode = generateRecoveryCode();
  const r = await db.query<{ id: string; created_at: string }>(
    "INSERT INTO accounts (recovery_hash, recovery_lookup, locale, country) VALUES ($1,$2,$3,$4) RETURNING id, created_at",
    [await hashPassword(normalizeRecoveryCode(recoveryCode)), lookupHash(recoveryCode), locale, country],
  );
  void recordMetric("account_created", 1, { country: country ?? undefined, language: locale });
  return { account: { id: r.rows[0]!.id, locale, country, createdAt: String(r.rows[0]!.created_at) }, recoveryCode };
}

export async function loginWithRecoveryCode(code: string, q?: Queryable): Promise<{ accountId: string; token: string; expiresAt: Date } | null> {
  const db = q ?? (await getDb());
  const norm = normalizeRecoveryCode(code);
  if (norm.length !== 24) return null;
  const r = await db.query<{ id: string; recovery_hash: string }>("SELECT id, recovery_hash FROM accounts WHERE recovery_lookup = $1 AND deleted_at IS NULL", [lookupHash(code)]);
  const row = r.rows[0];
  if (!row || !(await verifyPassword(norm, row.recovery_hash))) return null;
  return { accountId: row.id, ...(await issueAccountSession(row.id, db)) };
}

export async function issueAccountSession(accountId: string, q?: Queryable): Promise<{ token: string; expiresAt: Date }> {
  const db = q ?? (await getDb());
  const token = randomToken(32);
  const expiresAt = new Date(Date.now() + ACCOUNT_SESSION_DAYS * 86_400_000);
  await db.query("INSERT INTO account_sessions (account_id, token_hash, expires_at) VALUES ($1,$2,$3)", [accountId, hashToken(token), expiresAt.toISOString()]);
  return { token, expiresAt };
}

export async function accountFromToken(token: string | undefined | null, q?: Queryable): Promise<Account | null> {
  if (!token || token.length > 100) return null;
  const db = q ?? (await getDb());
  const r = await db.query<{ id: string; locale: string; country: string | null; created_at: string }>(
    `SELECT a.id, a.locale, a.country, a.created_at FROM account_sessions s JOIN accounts a ON a.id = s.account_id
     WHERE s.token_hash = $1 AND s.revoked_at IS NULL AND s.expires_at > now() AND a.deleted_at IS NULL`,
    [hashToken(token)],
  );
  const row = r.rows[0];
  return row ? { id: row.id, locale: row.locale, country: row.country, createdAt: String(row.created_at) } : null;
}

export async function revokeAccountSession(token: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  await db.query("UPDATE account_sessions SET revoked_at = now() WHERE token_hash = $1 AND revoked_at IS NULL", [hashToken(token)]);
}
export async function revokeAllAccountSessions(accountId: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  await db.query("UPDATE account_sessions SET revoked_at = now() WHERE account_id = $1 AND revoked_at IS NULL", [accountId]);
}

// ---- Consent ----
export async function grantConsent(accountId: string, kind: ConsentKind, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  await db.query("UPDATE consents SET revoked_at = now() WHERE account_id = $1 AND kind = $2 AND revoked_at IS NULL", [accountId, kind]);
  await db.query("INSERT INTO consents (account_id, kind, version) VALUES ($1,$2,$3)", [accountId, kind, CONSENT_VERSIONS[kind]]);
}
export async function hasConsent(accountId: string, kind: ConsentKind, q?: Queryable): Promise<boolean> {
  const db = q ?? (await getDb());
  const r = await db.query("SELECT 1 FROM consents WHERE account_id = $1 AND kind = $2 AND revoked_at IS NULL AND version = $3", [accountId, kind, CONSENT_VERSIONS[kind]]);
  return r.rows.length > 0;
}
/** Revoking a consent also removes the data that depended on it. */
export async function revokeConsent(accountId: string, kind: ConsentKind, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  await db.query("UPDATE consents SET revoked_at = now() WHERE account_id = $1 AND kind = $2 AND revoked_at IS NULL", [accountId, kind]);
  if (kind === "memory") await db.query("DELETE FROM memories WHERE account_id = $1", [accountId]);
  if (kind === "contacts") {
    await db.query("DELETE FROM contact_messages WHERE account_id = $1", [accountId]);
    await db.query("DELETE FROM contacts WHERE account_id = $1", [accountId]);
  }
}
export async function listConsents(accountId: string, q?: Queryable): Promise<{ kind: ConsentKind; version: number; grantedAt: string }[]> {
  const db = q ?? (await getDb());
  const r = await db.query<{ kind: ConsentKind; version: number; granted_at: string }>("SELECT kind, version, granted_at FROM consents WHERE account_id = $1 AND revoked_at IS NULL ORDER BY kind", [accountId]);
  return r.rows.map((x) => ({ kind: x.kind, version: x.version, grantedAt: new Date(x.granted_at).toISOString() }));
}

// ---- Export and deletion ----
export async function exportAccount(accountId: string, q?: Queryable): Promise<Record<string, unknown>> {
  const db = q ?? (await getDb());
  const acct = await db.query<{ locale: string; country: string | null; created_at: string }>("SELECT locale, country, created_at FROM accounts WHERE id = $1", [accountId]);
  const memories = await db.query<{ id: string; ciphertext: string; created_at: string; updated_at: string }>("SELECT id, ciphertext, created_at, updated_at FROM memories WHERE account_id = $1 ORDER BY created_at", [accountId]);
  const contacts = await db.query<{ id: string; label_enc: string; address_enc: string; channel: string; status: string; created_at: string }>(
    "SELECT id, label_enc, address_enc, channel, status, created_at FROM contacts WHERE account_id = $1 ORDER BY created_at",
    [accountId],
  );
  const messages = await db.query<{ status: string; include_location: boolean; created_at: string }>("SELECT status, include_location, created_at FROM contact_messages WHERE account_id = $1 ORDER BY created_at", [accountId]);
  return {
    exportedAt: new Date().toISOString(),
    note: "This export contains everything stored for this account. Guest conversations are never stored and therefore cannot be exported.",
    account: acct.rows[0] ? { locale: acct.rows[0].locale, country: acct.rows[0].country, createdAt: new Date(acct.rows[0].created_at).toISOString() } : null,
    consents: await listConsents(accountId, db),
    memories: memories.rows.map((m) => ({ id: m.id, text: decryptField(m.ciphertext, `memory:${accountId}`), createdAt: new Date(m.created_at).toISOString(), updatedAt: new Date(m.updated_at).toISOString() })),
    contacts: contacts.rows.map((c) => ({
      id: c.id,
      label: decryptField(c.label_enc, `contact-label:${accountId}`),
      address: c.status === "revoked" ? null : decryptField(c.address_enc, `contact-address:${accountId}`),
      channel: c.channel,
      status: c.status,
      createdAt: new Date(c.created_at).toISOString(),
    })),
    contactMessages: messages.rows.map((m) => ({ status: m.status, includedLocation: m.include_location, createdAt: new Date(m.created_at).toISOString() })),
  };
}

/** Hard-deletes the account and everything attached to it. Backups expire on the documented schedule. */
export async function deleteAccount(accountId: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  await db.query("DELETE FROM accounts WHERE id = $1", [accountId]);
  void recordMetric("account_deleted", 1);
}
