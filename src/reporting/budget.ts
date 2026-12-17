import { getEnv, isSimulated } from "@/config/env";
import { getDb, type Queryable } from "@/db";
import { recordMetric } from "./metrics";
import { getModelPriority } from "@/config/routing";

/**
 * Spend control. Default is zero new paid spend: with real (paid) providers configured
 * and no approved cap, new AI sessions are refused and only static help is served.
 * Active elevated-risk conversations may continue inside a bounded continuity reserve.
 */
export interface BudgetStatus {
  capMicroUsd: number;
  spentMicroUsd: number;
  pct: number;
  reserveMicroUsd: number;
  paidProviders: boolean;
  level: "simulated" | "no_budget" | "ok" | "notice_50" | "economy_75" | "restricted_90" | "exhausted" | "reserve_exhausted";
}
export type AdmissionKind = "new_text_session" | "new_voice_session" | "turn" | "voice_turn";
export interface Admission {
  allowed: boolean;
  reason: "ok" | "budget_exhausted" | "voice_restricted" | "no_budget_approved";
  /** Suggests the cheaper validated route (text instead of voice) while still allowed. */
  preferEconomy: boolean;
  status: BudgetStatus;
}

export function monthStart(d = new Date()): string {
  return `${d.toISOString().slice(0, 7)}-01`;
}

declare global {
  var __hfyBudgetCache: { at: number; status: BudgetStatus } | undefined;
}

export async function budgetStatus(q?: Queryable, now = new Date(), maxAgeMs = 10_000): Promise<BudgetStatus> {
  const cached = globalThis.__hfyBudgetCache;
  if (!q && cached && Date.now() - cached.at < maxAgeMs) return cached.status;
  const env = getEnv();
  const sim = isSimulated(env);
  const paidProviders = !(sim.parts.includes("llm") && (!env.FLAG_VOICE || (sim.parts.includes("stt") && sim.parts.includes("tts"))) && (env.SAFETY_EVAL_PROVIDER === "none" || env.SAFETY_EVAL_PROVIDER === "fake"));
  const db = q ?? (await getDb());
  const month = monthStart(now);
  const capRow = await db.query<{ cap_micro_usd: number }>("SELECT cap_micro_usd FROM budgets WHERE period_month = $1::date AND provider = '*'", [month]);
  const capMicroUsd = capRow.rows[0]?.cap_micro_usd ?? Math.round(env.MONTHLY_BUDGET_USD * 1_000_000);
  const spent = await db.query<{ total: number | null }>(
    "SELECT COALESCE(SUM(cost_micro_usd),0) AS total FROM cost_buckets WHERE simulated = false AND bucket_start >= $1::date AND bucket_start < ($1::date + interval '1 month')",
    [month],
  );
  const spentMicroUsd = Number(spent.rows[0]?.total ?? 0);
  const reserveMicroUsd = Math.round((capMicroUsd * env.CONTINUITY_RESERVE_PCT) / 100);
  const pct = capMicroUsd > 0 ? (spentMicroUsd / capMicroUsd) * 100 : spentMicroUsd > 0 ? 100 : 0;
  // Per-provider caps: any configured provider at or over its own cap exhausts admission.
  const perProvider = await db.query<{ provider: string; cap_micro_usd: number; spent: number }>(
    `SELECT b.provider, b.cap_micro_usd, COALESCE((SELECT SUM(c.cost_micro_usd) FROM cost_buckets c WHERE c.provider = b.provider AND c.simulated = false AND c.bucket_start >= $1::date AND c.bucket_start < ($1::date + interval '1 month')),0) AS spent
     FROM budgets b WHERE b.period_month = $1::date AND b.provider <> '*'`,
    [month],
  );
  const providerExhausted = perProvider.rows.some((r) => Number(r.spent) >= Number(r.cap_micro_usd));
  // Without a price list, spend cannot be measured, so a cap could never trip: treat as no budget.
  // The price list must cover the language-model provider that answers first, not just any provider.
  const priced = paidProviders ? (await db.query<{ n: number }>("SELECT count(*)::int AS n FROM pricing_versions WHERE provider = $2 AND effective_from <= $1::date + interval '1 month'", [month, (await getModelPriority(5_000, q))[0] ?? env.LLM_PROVIDER])).rows[0]!.n > 0 : true;
  let level: BudgetStatus["level"];
  if (!paidProviders) level = "simulated";
  else if (capMicroUsd === 0 || !priced) level = "no_budget";
  else if (providerExhausted && spentMicroUsd < capMicroUsd + reserveMicroUsd) level = "exhausted";
  else if (spentMicroUsd >= capMicroUsd + reserveMicroUsd) level = "reserve_exhausted";
  else if (pct >= 100) level = "exhausted";
  else if (pct >= 90) level = "restricted_90";
  else if (pct >= 75) level = "economy_75";
  else if (pct >= 50) level = "notice_50";
  else level = "ok";
  const status: BudgetStatus = { capMicroUsd, spentMicroUsd, pct, reserveMicroUsd, paidProviders, level };
  if (!q) globalThis.__hfyBudgetCache = { at: Date.now(), status };
  if (paidProviders && capMicroUsd > 0) await fireAlerts(db, month, pct);
  return status;
}

export function invalidateBudgetCache() {
  globalThis.__hfyBudgetCache = undefined;
}

async function fireAlerts(db: Queryable, month: string, pct: number): Promise<number[]> {
  const fired: number[] = [];
  for (const t of [50, 75, 90, 100]) {
    if (pct < t) continue;
    const r = await db.query("INSERT INTO budget_alerts (period_month, provider, threshold_pct) VALUES ($1::date,'*',$2) ON CONFLICT DO NOTHING", [month, t]);
    if (r.rowCount > 0) {
      fired.push(t);
      // One structured log line per threshold: the hosting platform's log alerts can page on it.
      process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: "warn", event: "budget_alert", threshold_pct: t, month }) + "\n");
    }
  }
  return fired;
}

/** Pure decision function, unit-tested across every level. */
export function decideAdmission(status: BudgetStatus, kind: AdmissionKind, elevatedRisk: boolean): Admission {
  const base = { status, preferEconomy: status.level === "economy_75" || status.level === "restricted_90" };
  const isNew = kind === "new_text_session" || kind === "new_voice_session";
  switch (status.level) {
    case "simulated":
    case "ok":
    case "notice_50":
    case "economy_75":
      return { ...base, allowed: true, reason: "ok" };
    case "no_budget":
      return { ...base, allowed: false, reason: "no_budget_approved" };
    case "restricted_90":
      if (kind === "new_voice_session") return { ...base, allowed: false, reason: "voice_restricted" };
      return { ...base, allowed: true, reason: "ok" };
    case "exhausted":
      // No new sessions. Ongoing conversations at elevated risk continue inside the reserve.
      if (!isNew && elevatedRisk) return { ...base, allowed: true, reason: "ok", preferEconomy: true };
      return { ...base, allowed: false, reason: "budget_exhausted" };
    case "reserve_exhausted":
      return { ...base, allowed: false, reason: "budget_exhausted" };
  }
}

export async function admit(kind: AdmissionKind, elevatedRisk: boolean, dims: { country?: string; language?: string } = {}): Promise<Admission> {
  let status: BudgetStatus;
  try {
    status = await budgetStatus();
  } catch {
    // Cannot read spend: fail closed for paid providers, open for simulation.
    const sim = isSimulated();
    status = { capMicroUsd: 0, spentMicroUsd: 0, pct: 0, reserveMicroUsd: 0, paidProviders: !sim.parts.includes("llm"), level: sim.parts.includes("llm") ? "simulated" : "no_budget" };
  }
  const decision = decideAdmission(status, kind, elevatedRisk);
  if (!decision.allowed) await recordMetric("budget_denied", 1, { ...dims, channel: kind.includes("voice") ? "voice" : "text" });
  return decision;
}
