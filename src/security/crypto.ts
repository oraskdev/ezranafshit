import { createCipheriv, createDecipheriv, createHmac, randomBytes, scrypt as scryptCb, timingSafeEqual, createHash } from "node:crypto";
import { getEnv } from "@/config/env";

export function randomToken(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}

export function sha256(input: string | Buffer): string {
  return createHash("sha256").update(input).digest("hex");
}

export function hmac(secret: string, input: string): string {
  return createHmac("sha256", secret).update(input).digest("hex");
}

/** Keyed hash for credentials at rest: the stored value cannot be replayed as a credential. */
export function hashToken(token: string): string {
  return hmac(getEnv().SESSION_SECRET!, `token:${token}`);
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  if (ab.length !== bb.length) return false;
  return timingSafeEqual(ab, bb);
}

// ---- Password / recovery-code hashing (scrypt) ----
const SCRYPT_N = 1 << 15;
function scrypt(password: string, salt: Buffer, keylen: number, N: number): Promise<Buffer> {
  return new Promise((resolve, reject) =>
    scryptCb(password, salt, keylen, { N, r: 8, p: 1, maxmem: 128 * N * 8 * 2 }, (err, key) => (err ? reject(err) : resolve(key))),
  );
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password.normalize("NFKC"), salt, 32, SCRYPT_N);
  return `scrypt$${SCRYPT_N}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [scheme, nStr, saltB64, keyB64] = stored.split("$");
  if (scheme !== "scrypt" || !nStr || !saltB64 || !keyB64) return false;
  const expected = Buffer.from(keyB64, "base64");
  const key = await scrypt(password.normalize("NFKC"), Buffer.from(saltB64, "base64"), expected.length, Number(nStr));
  return key.length === expected.length && timingSafeEqual(key, expected);
}

// ---- Field encryption (AES-256-GCM, key ring with rotation) ----
interface KeyRing {
  active: string;
  keys: Map<string, Buffer>;
}

export function parseKeyRing(spec: string, active?: string): KeyRing {
  const keys = new Map<string, Buffer>();
  for (const part of spec.split(",")) {
    const idx = part.indexOf(":");
    if (idx < 1) throw new Error("FIELD_ENCRYPTION_KEYS entries must look like id:base64key");
    const id = part.slice(0, idx).trim();
    const key = Buffer.from(part.slice(idx + 1).trim(), "base64");
    if (key.length !== 32) throw new Error(`Field encryption key "${id}" must be 32 bytes`);
    keys.set(id, key);
  }
  const activeId = active && active !== "" ? active : [...keys.keys()][0]!;
  if (!keys.has(activeId)) throw new Error("FIELD_ENCRYPTION_ACTIVE_KEY does not match any configured key id");
  return { active: activeId, keys };
}

function ring(): KeyRing {
  const env = getEnv();
  return parseKeyRing(env.FIELD_ENCRYPTION_KEYS!, env.FIELD_ENCRYPTION_ACTIVE_KEY);
}

/** Encrypts a field. `aad` binds the ciphertext to its row/owner so it cannot be moved between records. */
export function encryptField(plaintext: string, aad: string, keyRing: KeyRing = ring()): string {
  const key = keyRing.keys.get(keyRing.active)!;
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${keyRing.active}.${iv.toString("base64url")}.${tag.toString("base64url")}.${ct.toString("base64url")}`;
}

export function decryptField(payload: string, aad: string, keyRing: KeyRing = ring()): string {
  const [v, keyId, ivB64, tagB64, ctB64] = payload.split(".");
  if (v !== "v1" || !keyId || !ivB64 || !tagB64 || ctB64 === undefined) throw new Error("Malformed ciphertext");
  const key = keyRing.keys.get(keyId);
  if (!key) throw new Error("Unknown encryption key id");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
}

export function fieldKeyId(payload: string): string {
  return payload.split(".")[1] ?? "";
}

/** Sealing with an ad-hoc key (used for volatile guest context; key lives only in the session store). */
export function sealWithKey(key: Buffer, plaintext: string, aad: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `${iv.toString("base64url")}.${cipher.getAuthTag().toString("base64url")}.${ct.toString("base64url")}`;
}

export function openWithKey(key: Buffer, sealed: string, aad: string): string {
  const [ivB64, tagB64, ctB64] = sealed.split(".");
  if (!ivB64 || !tagB64 || ctB64 === undefined) throw new Error("Malformed sealed context");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(ivB64, "base64url"));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(tagB64, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(ctB64, "base64url")), decipher.final()]).toString("utf8");
}

// ---- TOTP (RFC 6238, SHA-1, 30s, 6 digits) ----
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
export function base32Decode(s: string): Buffer {
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of s.replace(/=+$/, "").toUpperCase()) {
    const idx = B32.indexOf(ch);
    if (idx < 0) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}
export function totpCode(secretB32: string, timeMs = Date.now(), stepSec = 30): string {
  const counter = Math.floor(timeMs / 1000 / stepSec);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const mac = createHmac("sha1", base32Decode(secretB32)).update(buf).digest();
  const offset = mac[mac.length - 1]! & 0xf;
  const code = ((mac[offset]! & 0x7f) << 24) | (mac[offset + 1]! << 16) | (mac[offset + 2]! << 8) | mac[offset + 3]!;
  return String(code % 1_000_000).padStart(6, "0");
}
export function verifyTotp(secretB32: string, code: string, timeMs = Date.now()): boolean {
  if (!/^\d{6}$/.test(code)) return false;
  for (const drift of [-1, 0, 1]) {
    if (safeEqual(totpCode(secretB32, timeMs + drift * 30_000), code)) return true;
  }
  return false;
}
export function newTotpSecret(): string {
  return base32Encode(randomBytes(20));
}
