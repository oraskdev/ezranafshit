import { getDb, type Queryable } from "@/db";
import { sha256 } from "@/security/crypto";

/** Append-only, hash-chained audit trail. `detail` must never contain secrets or user content. */
export interface AuditInput {
  actor: string;
  actorRole: string;
  action: string;
  target?: string | null;
  detail?: Record<string, string | number | boolean | null>;
}

function canonical(obj: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
}

const FORBIDDEN_KEYS = /pass|secret|token|key|transcript|message_body|content|code/i;

export async function audit(input: AuditInput, q?: Queryable): Promise<void> {
  const detail: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input.detail ?? {})) {
    detail[k] = FORBIDDEN_KEYS.test(k) ? "[redacted]" : v;
  }
  const sorted = canonical(detail);
  const db = q ?? (await getDb());
  // The unique index on prev_hash rejects a second writer on the same predecessor; it retries on the new tail.
  for (let attempt = 0; ; attempt++) {
    try {
      await append(db, input, sorted);
      return;
    } catch (e) {
      if (attempt >= 4 || !/audit_events_prev_hash_key|unique/i.test(String((e as Error).message))) throw e;
    }
  }
}

async function append(db: Queryable, input: AuditInput, sorted: Record<string, unknown>): Promise<void> {
  const prev = await db.query<{ hash: string }>("SELECT hash FROM audit_events ORDER BY id DESC LIMIT 1");
  const prevHash = prev.rows[0]?.hash ?? "genesis";
  const createdAt = new Date().toISOString();
  const hash = sha256(JSON.stringify([prevHash, input.actor, input.actorRole, input.action, input.target ?? null, sorted, createdAt]));
  await db.query("INSERT INTO audit_events (actor, actor_role, action, target, detail, created_at, prev_hash, hash) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)", [
    input.actor,
    input.actorRole,
    input.action,
    input.target ?? null,
    JSON.stringify(sorted),
    createdAt,
    prevHash,
    hash,
  ]);
}

export async function verifyAuditChain(q?: Queryable): Promise<{ ok: boolean; brokenAt: number | null; count: number }> {
  const db = q ?? (await getDb());
  const rows = await db.query<{ id: number; actor: string; actor_role: string; action: string; target: string | null; detail: unknown; created_at: string | Date; prev_hash: string; hash: string }>(
    "SELECT id, actor, actor_role, action, target, detail, created_at, prev_hash, hash FROM audit_events ORDER BY id ASC",
  );
  let prev = "genesis";
  for (const r of rows.rows) {
    const createdAt = r.created_at instanceof Date ? r.created_at.toISOString() : new Date(r.created_at).toISOString();
    const detail = canonical((typeof r.detail === "string" ? JSON.parse(r.detail) : r.detail) as Record<string, unknown>);
    const expected = sha256(JSON.stringify([prev, r.actor, r.actor_role, r.action, r.target, detail, createdAt]));
    if (r.prev_hash !== prev || r.hash !== expected) return { ok: false, brokenAt: r.id, count: rows.rows.length };
    prev = r.hash;
  }
  return { ok: true, brokenAt: null, count: rows.rows.length };
}
