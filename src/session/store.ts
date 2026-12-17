import { randomBytes } from "node:crypto";
import { getEnv } from "@/config/env";
import { hashToken, randomToken, safeEqual } from "@/security/crypto";
import { emptySafetyMemory, type SessionSafetyMemory } from "@/safety/types";
import type { ListeningStyle } from "@/conversation/prompts";
import type { VoiceId } from "@/providers/types";

/**
 * Volatile guest session coordination.
 * The store holds ONLY coordination metadata and a per-session sealing key.
 * Conversation content is never written here: it travels as a sealed blob held by the
 * browser tab, encrypted with the key below. Deleting the session destroys the key,
 * which makes any copy of the blob unreadable (crypto-erasure).
 */
export interface GuestSession {
  id: string;
  secretHash: string;
  ctxKey: string;
  createdAt: number;
  lastSeenAt: number;
  hardExpiresAt: number;
  locale: string;
  country: string;
  channel: "text" | "voice";
  style: ListeningStyle;
  voice: VoiceId;
  speed: number;
  disclosureVersion: number;
  safety: SessionSafetyMemory;
  turnCount: number;
  recentTurnIds: string[];
  /** Monotonic counter for server events of this session. */
  seq: number;
  /** Incremented on interruption; in-flight output from an older epoch is discarded. */
  epoch: number;
  accountId: string | null;
  simulated: boolean;
}

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSec: number): Promise<void>;
  del(key: string): Promise<void>;
  incr(key: string, ttlSec: number): Promise<number>;
  count(prefix: string): Promise<number>;
  /** Atomically sets the key only if absent. Returns true when it was set. */
  setIfAbsent(key: string, value: string, ttlSec: number): Promise<boolean>;
  ping(): Promise<boolean>;
}

export class MemoryStore implements KeyValueStore {
  private map = new Map<string, { v: string; exp: number }>();
  private timer: ReturnType<typeof setInterval>;
  constructor() {
    this.timer = setInterval(() => this.sweep(), 15_000);
    this.timer.unref?.();
  }
  private sweep() {
    const now = Date.now();
    for (const [k, e] of this.map) if (e.exp <= now) this.map.delete(k);
  }
  async get(key: string) {
    const e = this.map.get(key);
    if (!e) return null;
    if (e.exp <= Date.now()) {
      this.map.delete(key);
      return null;
    }
    return e.v;
  }
  async set(key: string, value: string, ttlSec: number) {
    this.map.set(key, { v: value, exp: Date.now() + ttlSec * 1000 });
  }
  async del(key: string) {
    this.map.delete(key);
  }
  async incr(key: string, ttlSec: number) {
    const cur = await this.get(key);
    const n = (cur ? Number(cur) : 0) + 1;
    const exp = cur ? this.map.get(key)!.exp : Date.now() + ttlSec * 1000;
    this.map.set(key, { v: String(n), exp });
    return n;
  }
  async count(prefix: string) {
    this.sweep();
    let n = 0;
    for (const k of this.map.keys()) if (k.startsWith(prefix)) n++;
    return n;
  }
  async setIfAbsent(key: string, value: string, ttlSec: number) {
    if ((await this.get(key)) !== null) return false;
    await this.set(key, value, ttlSec);
    return true;
  }
  async ping() {
    return true;
  }
  clear() {
    this.map.clear();
  }
}

export class RedisStore implements KeyValueStore {
  private client: import("ioredis").default | null = null;
  constructor(private readonly url: string) {}
  private async c() {
    if (!this.client) {
      const { default: Redis } = await import("ioredis");
      this.client = new Redis(this.url, { maxRetriesPerRequest: 2, enableOfflineQueue: true, commandTimeout: 3000, lazyConnect: false, connectTimeout: 5000 });
      this.client.on("error", () => undefined);
    }
    return this.client;
  }
  async get(key: string) {
    return (await this.c()).get(key);
  }
  async set(key: string, value: string, ttlSec: number) {
    await (await this.c()).set(key, value, "EX", Math.max(1, Math.ceil(ttlSec)));
  }
  async del(key: string) {
    await (await this.c()).del(key);
  }
  async incr(key: string, ttlSec: number) {
    const c = await this.c();
    const n = await c.incr(key);
    if (n === 1) await c.expire(key, Math.max(1, Math.ceil(ttlSec)));
    return n;
  }
  async count(prefix: string) {
    const c = await this.c();
    let cursor = "0";
    let n = 0;
    do {
      const [next, keys] = await c.scan(cursor, "MATCH", `${prefix}*`, "COUNT", 500);
      cursor = next;
      n += keys.length;
    } while (cursor !== "0");
    return n;
  }
  async setIfAbsent(key: string, value: string, ttlSec: number) {
    const r = await (await this.c()).set(key, value, "EX", Math.max(1, Math.ceil(ttlSec)), "NX");
    return r === "OK";
  }
  async ping() {
    try {
      return (await (await this.c()).ping()) === "PONG";
    } catch {
      return false;
    }
  }
}

declare global {
  var __hfyKv: KeyValueStore | undefined;
}
export function getKv(): KeyValueStore {
  if (!globalThis.__hfyKv) {
    const env = getEnv();
    globalThis.__hfyKv = env.REDIS_URL ? new RedisStore(env.REDIS_URL) : new MemoryStore();
  }
  return globalThis.__hfyKv;
}
export function setKvForTests(kv: KeyValueStore | undefined) {
  globalThis.__hfyKv = kv;
}

const SESSION_PREFIX = "hfy:gs:";

export interface StartOptions {
  locale: string;
  country: string;
  channel: "text" | "voice";
  style: ListeningStyle;
  voice: VoiceId;
  speed: number;
  disclosureVersion: number;
  accountId?: string | null;
  simulated: boolean;
}

function ttlFor(s: GuestSession): number {
  const env = getEnv();
  const idle = env.GUEST_INACTIVITY_MINUTES * 60;
  const hard = Math.floor((s.hardExpiresAt - Date.now()) / 1000);
  return Math.max(1, Math.min(idle, hard));
}

export async function createGuestSession(opts: StartOptions): Promise<{ session: GuestSession; credential: string }> {
  const env = getEnv();
  const id = randomToken(16);
  const secret = randomToken(32);
  const now = Date.now();
  const session: GuestSession = {
    id,
    secretHash: hashToken(secret),
    ctxKey: randomBytes(32).toString("base64"),
    createdAt: now,
    lastSeenAt: now,
    hardExpiresAt: now + env.GUEST_MAX_SESSION_MINUTES * 60_000,
    locale: opts.locale,
    country: opts.country,
    channel: opts.channel,
    style: opts.style,
    voice: opts.voice,
    speed: opts.speed,
    disclosureVersion: opts.disclosureVersion,
    safety: emptySafetyMemory(),
    turnCount: 0,
    recentTurnIds: [],
    seq: 0,
    epoch: 0,
    accountId: opts.accountId ?? null,
    simulated: opts.simulated,
  };
  await getKv().set(SESSION_PREFIX + id, JSON.stringify(session), ttlFor(session));
  return { session, credential: `${id}.${secret}` };
}

export type AuthFailure = "missing" | "malformed" | "unknown_or_expired" | "bad_secret";

export async function authenticateGuest(credential: string | null | undefined): Promise<{ ok: true; session: GuestSession } | { ok: false; reason: AuthFailure }> {
  if (!credential) return { ok: false, reason: "missing" };
  const dot = credential.indexOf(".");
  if (dot < 8 || credential.length > 200) return { ok: false, reason: "malformed" };
  const id = credential.slice(0, dot);
  const secret = credential.slice(dot + 1);
  if (!/^[A-Za-z0-9_-]+$/.test(id) || !/^[A-Za-z0-9_-]+$/.test(secret)) return { ok: false, reason: "malformed" };
  const raw = await getKv().get(SESSION_PREFIX + id);
  if (!raw) return { ok: false, reason: "unknown_or_expired" };
  const session = JSON.parse(raw) as GuestSession;
  if (session.hardExpiresAt <= Date.now()) {
    await getKv().del(SESSION_PREFIX + id);
    return { ok: false, reason: "unknown_or_expired" };
  }
  if (!safeEqual(session.secretHash, hashToken(secret))) return { ok: false, reason: "bad_secret" };
  return { ok: true, session };
}

export async function loadGuestSession(id: string): Promise<GuestSession | null> {
  const raw = await getKv().get(SESSION_PREFIX + id);
  if (!raw) return null;
  const session = JSON.parse(raw) as GuestSession;
  return session.hardExpiresAt > Date.now() ? session : null;
}

export async function saveGuestSession(session: GuestSession): Promise<void> {
  session.lastSeenAt = Date.now();
  await getKv().set(SESSION_PREFIX + session.id, JSON.stringify(session), ttlFor(session));
}

/** Ends a session immediately. The sealing key is destroyed with it. */
export async function endGuestSession(id: string): Promise<void> {
  await getKv().del(SESSION_PREFIX + id);
}

export async function activeGuestSessions(): Promise<number> {
  return getKv().count(SESSION_PREFIX);
}

export function sessionExpiry(session: GuestSession): { idleExpiresAt: number; hardExpiresAt: number } {
  return { idleExpiresAt: Math.min(session.hardExpiresAt, session.lastSeenAt + getEnv().GUEST_INACTIVITY_MINUTES * 60_000), hardExpiresAt: session.hardExpiresAt };
}
