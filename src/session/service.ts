import { z } from "zod";
import { getEnv, isSimulated } from "@/config/env";
import { getDb } from "@/db";
import { getFlags } from "@/config/flags";
import { countryActivation } from "@/countries";
import { LISTENING_STYLES } from "@/conversation/prompts";
import { VOICE_IDS } from "@/providers/types";
import { admit } from "@/reporting/budget";
import { recordMetric } from "@/reporting/metrics";
import { resourceOverlay } from "@/resources/overlay";
import { CONSENT_VERSIONS } from "@/consent/accounts";
import { createGuestSession, endGuestSession, getKv, type GuestSession } from "./store";
import type { ErrorCode } from "@/lib/http";

export const startSchema = z.object({
  channel: z.enum(["text", "voice"]),
  locale: z.enum(["he", "en", "ar", "ru"]),
  country: z.string().regex(/^[A-Z]{2}$/),
  style: z.enum(LISTENING_STYLES as [string, ...string[]]).default("listening"),
  voice: z.enum(VOICE_IDS as [string, ...string[]]).default("warm_feminine"),
  speed: z.number().min(0.7).max(1.5).default(1),
  adultConfirmed: z.boolean(),
  disclosureAccepted: z.boolean(),
});
export type StartInput = z.infer<typeof startSchema>;

export type StartResult =
  | { ok: true; session: GuestSession; credential: string; simulated: boolean; preferEconomy: boolean }
  | { ok: false; code: ErrorCode; status: number };

/** All admission rules for a new AI session, in one place. Urgent help never depends on any of them. */
export async function startSession(input: StartInput, accountId: string | null): Promise<StartResult> {
  const dims = { country: input.country, language: input.locale, channel: input.channel };
  const flags = await getFlags();
  if (!flags.new_ai_sessions || flags.outage_mode) return { ok: false, code: "ai_sessions_disabled", status: 503 };
  if (getEnv().APP_ENV === "production" && !(await releaseApproved())) return { ok: false, code: "ai_sessions_disabled", status: 503 };
  if (!input.adultConfirmed) return { ok: false, code: "age_confirmation_required", status: 400 };
  if (!input.disclosureAccepted) return { ok: false, code: "disclosure_required", status: 400 };
  const activation = countryActivation(input.country, await resourceOverlay());
  if (!activation.active) {
    void recordMetric("country_denied", 1, dims);
    return { ok: false, code: "country_unavailable", status: 403 };
  }
  if (input.channel === "voice" && !flags.voice) return { ok: false, code: "voice_disabled", status: 503 };
  const admission = await admit(input.channel === "voice" ? "new_voice_session" : "new_text_session", false, dims);
  if (!admission.allowed) return { ok: false, code: admission.reason === "voice_restricted" ? "voice_restricted" : "budget_exhausted", status: 503 };
  const simulated = isSimulated().parts.includes("llm");
  const { session, credential } = await createGuestSession({
    locale: input.locale,
    country: input.country,
    channel: input.channel,
    style: input.style as GuestSession["style"],
    voice: input.voice as GuestSession["voice"],
    speed: input.speed,
    disclosureVersion: CONSENT_VERSIONS.ai_disclosure,
    accountId,
    simulated,
  });
  void recordMetric("session_started", 1, { ...dims, simulated });
  return { ok: true, session, credential, simulated, preferEconomy: admission.preferEconomy };
}

/**
 * Listening time is accumulated turn by turn as the gap since the previous activity, capped at
 * five minutes, so sessions that are abandoned (never explicitly ended) are still counted.
 */
export function listeningSeconds(session: GuestSession, now = Date.now()): number {
  return Math.max(0, Math.min(300, Math.round((now - session.lastSeenAt) / 1000)));
}

export async function finishSession(session: GuestSession): Promise<void> {
  const seconds = listeningSeconds(session);
  const dims = { country: session.country, language: session.locale, channel: session.channel, simulated: session.simulated };
  await endGuestSession(session.id);
  void recordMetric("session_ended", 1, dims);
  void recordMetric("session_seconds", seconds, dims);
}

export const RELEASE_ID = "pilot-1";
export const RELEASE_AREAS = ["mental_health", "crisis_prevention", "social_work", "security", "legal", "privacy", "operations", "funding", "owner_launch"] as const;
declare global {
  var __hfyRelease: { at: number; ok: boolean } | undefined;
}
/**
 * Production gate: AI sessions open only when every review area of the current release is
 * recorded as approved by a named reviewer. A green build alone never opens the service.
 */
export async function releaseApproved(maxAgeMs = 30_000): Promise<boolean> {
  const cached = globalThis.__hfyRelease;
  if (cached && Date.now() - cached.at < maxAgeMs) return cached.ok;
  let ok = false;
  try {
    const db = await getDb();
    const r = await db.query<{ area: string }>("SELECT area FROM release_approvals WHERE release = $1 AND status = 'approved'", [RELEASE_ID]);
    const approved = new Set(r.rows.map((x) => x.area));
    ok = RELEASE_AREAS.every((a) => approved.has(a));
  } catch {
    ok = false;
  }
  globalThis.__hfyRelease = { at: Date.now(), ok };
  return ok;
}

/** One turn at a time per session, across replicas. */
export async function acquireTurnLock(sessionId: string, ttlSec = 90): Promise<boolean> {
  return getKv().setIfAbsent(`hfy:lock:${sessionId}`, "1", ttlSec);
}
export async function releaseTurnLock(sessionId: string): Promise<void> {
  await getKv().del(`hfy:lock:${sessionId}`);
}
