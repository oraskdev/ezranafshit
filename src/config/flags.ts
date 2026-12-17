import { getEnv } from "@/config/env";
import { getDb } from "@/db";

/**
 * Independent kill switches. Environment values are the deploy-time defaults;
 * an admin can override a flag at runtime (stored in feature_flags, audited).
 * A flag that is off in the environment can never be turned on at runtime for
 * the high-risk switches (live payments, realtime voice, human handoff).
 */
export const FLAG_KEYS = ["new_ai_sessions", "voice", "realtime_voice", "messaging", "payments", "live_payments", "memory", "human_handoff", "outage_mode"] as const;
export type FlagKey = (typeof FLAG_KEYS)[number];
export type Flags = Record<FlagKey, boolean>;

const ENV_LOCKED: FlagKey[] = ["live_payments", "realtime_voice", "human_handoff"];

export function envFlags(): Flags {
  const env = getEnv();
  return {
    new_ai_sessions: env.FLAG_NEW_AI_SESSIONS,
    voice: env.FLAG_VOICE,
    realtime_voice: env.FLAG_REALTIME_VOICE,
    messaging: env.FLAG_MESSAGING,
    payments: env.FLAG_PAYMENTS,
    live_payments: env.FLAG_LIVE_PAYMENTS,
    memory: env.FLAG_MEMORY,
    human_handoff: env.FLAG_HUMAN_HANDOFF,
    outage_mode: false,
  };
}

declare global {
  var __hfyFlagCache: { at: number; flags: Flags } | undefined;
  var __hfyFlagOverrides: Partial<Flags> | undefined;
}

export async function getFlags(maxAgeMs = 5_000): Promise<Flags> {
  const cached = globalThis.__hfyFlagCache;
  if (cached && Date.now() - cached.at < maxAgeMs) return cached.flags;
  const flags = envFlags();
  try {
    const db = await getDb();
    const rows = await db.query<{ key: string; enabled: boolean }>("SELECT key, enabled FROM feature_flags");
    const overrides: Partial<Flags> = {};
    for (const row of rows.rows) if (FLAG_KEYS.includes(row.key as FlagKey)) overrides[row.key as FlagKey] = row.enabled;
    globalThis.__hfyFlagOverrides = overrides;
  } catch {
    // Database unreachable: keep the last overrides this process saw, so a switch that an
    // operator turned off does not silently come back on during an outage.
  }
  for (const [k, enabled] of Object.entries(globalThis.__hfyFlagOverrides ?? {})) {
    const key = k as FlagKey;
    if (ENV_LOCKED.includes(key) && !flags[key]) continue;
    flags[key] = enabled as boolean;
  }
  const env = getEnv();
  if (env.APP_ENV === "production") {
    // The startup check covers environment flags only; a console override must obey the same rule.
    if (env.EMAIL_PROVIDER === "fake") flags.messaging = false;
    if (env.STT_PROVIDER === "fake" || env.TTS_PROVIDER === "fake") flags.voice = false;
    if (env.PAYMENT_PROVIDER === "sandbox") flags.payments = false;
  }
  if (flags.outage_mode) {
    flags.new_ai_sessions = false;
  }
  if (!flags.payments) flags.live_payments = false;
  globalThis.__hfyFlagCache = { at: Date.now(), flags };
  return flags;
}

export function invalidateFlagCache(): void {
  globalThis.__hfyFlagCache = undefined;
}
/** Test helper: forget the remembered runtime overrides. */
export function resetFlagOverrides(): void {
  globalThis.__hfyFlagCache = undefined;
  globalThis.__hfyFlagOverrides = undefined;
}
