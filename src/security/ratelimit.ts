import { hmac } from "@/security/crypto";
import { getEnv } from "@/config/env";
import { getKv } from "@/session/store";

/**
 * Distributed fixed-window rate limiting. Client addresses are never stored:
 * only a keyed hash that rotates daily, inside short-lived counters.
 */
export interface RateRule {
  name: string;
  limit: number;
  windowSec: number;
}

export const RATE_RULES = {
  sessionStart: { name: "session_start", limit: 12, windowSec: 600 },
  turn: { name: "turn", limit: 40, windowSec: 60 },
  voiceTurn: { name: "voice_turn", limit: 30, windowSec: 60 },
  auth: { name: "auth", limit: 10, windowSec: 600 },
  adminLogin: { name: "admin_login", limit: 8, windowSec: 900 },
  contactSend: { name: "contact_send", limit: 5, windowSec: 3600 },
  donate: { name: "donate", limit: 10, windowSec: 600 },
  generic: { name: "generic", limit: 120, windowSec: 60 },
} satisfies Record<string, RateRule>;

/**
 * Client address for rate limiting only. Prefers the header set by the hosting edge
 * (which a client cannot forge), then falls back to the forwarded chain.
 */
export function clientAddress(headers: Headers): string {
  return headers.get("cf-connecting-ip") || headers.get("true-client-ip") || headers.get("x-forwarded-for")?.split(",")[0]?.trim() || headers.get("x-real-ip") || "local";
}

export function clientKey(headers: Headers): string {
  const day = new Date().toISOString().slice(0, 10);
  return hmac(getEnv().SESSION_SECRET!, `rl:${day}:${clientAddress(headers)}`).slice(0, 24);
}

export async function rateLimit(rule: RateRule, subject: string): Promise<{ ok: boolean; remaining: number; retryAfterSec: number }> {
  const window = Math.floor(Date.now() / 1000 / rule.windowSec);
  const key = `hfy:rl:${rule.name}:${subject}:${window}`;
  try {
    const n = await getKv().incr(key, rule.windowSec);
    const retry = rule.windowSec - (Math.floor(Date.now() / 1000) % rule.windowSec);
    return { ok: n <= rule.limit, remaining: Math.max(0, rule.limit - n), retryAfterSec: retry };
  } catch {
    // Coordination store unavailable: fail closed for writes that cost money, callers decide.
    return { ok: false, remaining: 0, retryAfterSec: 5 };
  }
}
