import { getEnv } from "../src/config/env";
import { createPgDb } from "../src/db";
import { decryptField, encryptField, fieldKeyId, parseKeyRing } from "../src/security/crypto";

/**
 * Re-encrypts every encrypted field with the active key. Run after adding a new key id to
 * FIELD_ENCRYPTION_KEYS and pointing FIELD_ENCRYPTION_ACTIVE_KEY at it; remove the old key only
 * after this reports zero rows left on it. Idempotent.
 */
async function main() {
  const env = getEnv();
  if (!env.DATABASE_URL) throw new Error("DATABASE_URL is required");
  const active = parseKeyRing(env.FIELD_ENCRYPTION_KEYS!, env.FIELD_ENCRYPTION_ACTIVE_KEY).active;
  const db = await createPgDb(env.DATABASE_URL, { max: 1 });
  const counts: Record<string, number> = {};
  const rotate = (value: string, aad: string) => (fieldKeyId(value) === active ? null : encryptField(decryptField(value, aad), aad));
  try {
    for (const m of (await db.query<{ id: string; account_id: string; ciphertext: string }>("SELECT id, account_id, ciphertext FROM memories WHERE key_id <> $1", [active])).rows) {
      const next = rotate(m.ciphertext, `memory:${m.account_id}`);
      if (next) await db.query("UPDATE memories SET ciphertext = $1, key_id = $2 WHERE id = $3", [next, active, m.id]);
      counts.memories = (counts.memories ?? 0) + 1;
    }
    for (const c of (await db.query<{ id: string; account_id: string; label_enc: string; address_enc: string }>("SELECT id, account_id, label_enc, address_enc FROM contacts")).rows) {
      const label = rotate(c.label_enc, `contact-label:${c.account_id}`);
      const address = rotate(c.address_enc, `contact-address:${c.account_id}`);
      if (label || address) {
        await db.query("UPDATE contacts SET label_enc = COALESCE($1, label_enc), address_enc = COALESCE($2, address_enc) WHERE id = $3", [label, address, c.id]);
        counts.contacts = (counts.contacts ?? 0) + 1;
      }
    }
    for (const a of (await db.query<{ id: string; email: string; totp_secret_enc: string | null }>("SELECT id, email, totp_secret_enc FROM admin_users WHERE totp_secret_enc IS NOT NULL")).rows) {
      const next = rotate(a.totp_secret_enc!, `admin-totp:${a.email}`);
      if (next) {
        await db.query("UPDATE admin_users SET totp_secret_enc = $1 WHERE id = $2", [next, a.id]);
        counts.admin_totp = (counts.admin_totp ?? 0) + 1;
      }
    }
    console.log(JSON.stringify({ event: "field_key_rotation", active_key: active, re_encrypted: counts }));
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
