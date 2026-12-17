import { getDb, type Queryable } from "@/db";
import { decryptField, encryptField, fieldKeyId } from "@/security/crypto";
import { hasConsent } from "@/consent/accounts";
import { recordMetric } from "@/reporting/metrics";

/** Private memory: short facts the person explicitly chose to save, encrypted per account. */
export const MAX_MEMORIES = 50;
export const MAX_MEMORY_CHARS = 300;

export class MemoryError extends Error {
  constructor(public readonly code: "consent_required" | "too_long" | "empty" | "limit_reached" | "not_found") {
    super(code);
  }
}

export interface MemoryItem {
  id: string;
  text: string;
  createdAt: string;
  updatedAt: string;
}

const aad = (accountId: string) => `memory:${accountId}`;

function validate(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  if (t.length === 0) throw new MemoryError("empty");
  if (t.length > MAX_MEMORY_CHARS) throw new MemoryError("too_long");
  return t;
}

export async function addMemory(accountId: string, text: string, q?: Queryable): Promise<MemoryItem> {
  const db = q ?? (await getDb());
  if (!(await hasConsent(accountId, "memory", db))) throw new MemoryError("consent_required");
  const clean = validate(text);
  const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM memories WHERE account_id = $1", [accountId]);
  if ((count.rows[0]?.n ?? 0) >= MAX_MEMORIES) throw new MemoryError("limit_reached");
  const ct = encryptField(clean, aad(accountId));
  const r = await db.query<{ id: string; created_at: string; updated_at: string }>("INSERT INTO memories (account_id, ciphertext, key_id) VALUES ($1,$2,$3) RETURNING id, created_at, updated_at", [accountId, ct, fieldKeyId(ct)]);
  void recordMetric("memory_saved", 1);
  const row = r.rows[0]!;
  return { id: row.id, text: clean, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString() };
}

export async function listMemories(accountId: string, q?: Queryable): Promise<MemoryItem[]> {
  const db = q ?? (await getDb());
  const r = await db.query<{ id: string; ciphertext: string; created_at: string; updated_at: string }>("SELECT id, ciphertext, created_at, updated_at FROM memories WHERE account_id = $1 ORDER BY created_at", [accountId]);
  return r.rows.map((m) => ({ id: m.id, text: decryptField(m.ciphertext, aad(accountId)), createdAt: new Date(m.created_at).toISOString(), updatedAt: new Date(m.updated_at).toISOString() }));
}

export async function updateMemory(accountId: string, id: string, text: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  if (!(await hasConsent(accountId, "memory", db))) throw new MemoryError("consent_required");
  const ct = encryptField(validate(text), aad(accountId));
  const r = await db.query("UPDATE memories SET ciphertext = $1, key_id = $2, updated_at = now() WHERE id = $3 AND account_id = $4", [ct, fieldKeyId(ct), id, accountId]);
  if (r.rowCount === 0) throw new MemoryError("not_found");
}

export async function deleteMemory(accountId: string, id: string, q?: Queryable): Promise<void> {
  const db = q ?? (await getDb());
  const r = await db.query("DELETE FROM memories WHERE id = $1 AND account_id = $2", [id, accountId]);
  if (r.rowCount === 0) throw new MemoryError("not_found");
}

/** Facts for the prompt. Returns nothing unless consent is active and the kill switch is on. */
export async function memoryFactsForPrompt(accountId: string | null, memoryEnabled: boolean, q?: Queryable): Promise<string[]> {
  if (!accountId || !memoryEnabled) return [];
  const db = q ?? (await getDb());
  if (!(await hasConsent(accountId, "memory", db))) return [];
  return (await listMemories(accountId, db)).slice(0, 20).map((m) => m.text);
}

/** Re-encrypts rows that use a retired key id with the active key (key rotation job). */
export async function rotateMemoryKeys(activeKeyId: string, q?: Queryable): Promise<number> {
  const db = q ?? (await getDb());
  const rows = await db.query<{ id: string; account_id: string; ciphertext: string }>("SELECT id, account_id, ciphertext FROM memories WHERE key_id <> $1 LIMIT 500", [activeKeyId]);
  for (const row of rows.rows) {
    const ct = encryptField(decryptField(row.ciphertext, aad(row.account_id)), aad(row.account_id));
    await db.query("UPDATE memories SET ciphertext = $1, key_id = $2 WHERE id = $3", [ct, fieldKeyId(ct), row.id]);
  }
  return rows.rows.length;
}
