import { getEnv } from "@/config/env";
import { getDb, type Queryable } from "@/db";
import { hmac } from "@/security/crypto";
import { percentileFromHistogram, type MetricName } from "./metrics";

/**
 * Aggregate reporting for the owner dashboard.
 *
 * Disclosure control:
 *  - Small cells: a non-zero count below K in any breakdown or filtered view is suppressed.
 *  - No differencing: every value in a breakdown or filtered view carries a small deterministic
 *    perturbation (the "cell key" method). The same cell always gets the same perturbation, so
 *    repeating a query cannot average it away, and subtracting published parts from a published
 *    total does not recover a suppressed cell. Unfiltered top-level totals stay exact.
 *  - A report may combine at most ONE filter dimension with ONE breakdown dimension.
 *  - Requests, sessions and people are different things. Only events and sessions are counted;
 *    the system has no notion of unique people for guests and never estimates one.
 */
export const K_THRESHOLD = 5;
export const MAX_PERTURBATION = 2;

export type Dimension = "country" | "language" | "channel";
export type Period = "day" | "week" | "month";
export type CellStatus = "ok" | "zero" | "suppressed" | "unavailable";

export interface Cell {
  value: number | null;
  status: CellStatus;
}

export interface ReportFilter {
  dimension?: Dimension;
  value?: string;
}

export const COUNT_METRICS: MetricName[] = [
  "session_started",
  "session_ended",
  "turn",
  "voice_turn",
  "safety_state_1",
  "safety_state_2",
  "safety_state_3",
  "safety_state_4",
  "safety_fail_closed",
  "output_blocked",
  "minor_transition",
  "help_page_view",
  "help_click",
  "quick_exit",
  "disconnect",
  "interruption",
  "technical_error",
  "provider_error",
  "provider_timeout",
  "budget_denied",
  "country_denied",
  "contact_message_sent",
  "memory_saved",
  "account_created",
  "account_deleted",
  "unpriced_usage",
];

/** Deterministic perturbation in [-MAX, +MAX] for a cell, keyed with a server secret. */
export function cellNoise(cellKey: string): number {
  const h = hmac(getEnv().SESSION_SECRET!, `cell:${cellKey}`);
  return (parseInt(h.slice(0, 8), 16) % (2 * MAX_PERTURBATION + 1)) - MAX_PERTURBATION;
}

export function protect(raw: number, opts: { breakdown: boolean; filtered: boolean; cellKey?: string }): Cell {
  if (raw === 0) return { value: 0, status: "zero" };
  const restricted = opts.breakdown || opts.filtered;
  if (restricted && raw < K_THRESHOLD) return { value: null, status: "suppressed" };
  if (restricted && opts.cellKey) return { value: Math.max(K_THRESHOLD, raw + cellNoise(opts.cellKey)), status: "ok" };
  return { value: raw, status: "ok" };
}

export function periodRange(period: Period, now = new Date()): { from: Date; to: Date; prevFrom: Date } {
  const to = new Date(now);
  const ms = { day: 86_400_000, week: 7 * 86_400_000, month: 30 * 86_400_000 }[period];
  const from = new Date(to.getTime() - ms);
  return { from, to, prevFrom: new Date(from.getTime() - ms) };
}

function assertDim(d: string | undefined): asserts d is Dimension | undefined {
  if (d !== undefined && !["country", "language", "channel"].includes(d)) throw new Error("invalid dimension");
}

async function sumMetric(db: Queryable, metric: string, from: Date, to: Date, simulated: boolean, filter: ReportFilter): Promise<number> {
  assertDim(filter.dimension);
  const params: unknown[] = [metric, from.toISOString(), to.toISOString(), simulated];
  let where = "";
  if (filter.dimension && filter.value) {
    params.push(filter.value);
    where = ` AND ${filter.dimension} = $5`;
  }
  const r = await db.query<{ total: number | null }>(`SELECT COALESCE(SUM(value),0) AS total FROM usage_buckets WHERE metric = $1 AND bucket_start >= $2 AND bucket_start < $3 AND simulated = $4${where}`, params);
  return Number(r.rows[0]?.total ?? 0);
}

export interface Counter {
  metric: string;
  current: Cell;
  previous: Cell;
  /** Percent change against the previous period; null when it cannot be computed. */
  trendPct: number | null;
  simulated: Cell;
}

export async function counters(period: Period, filter: ReportFilter = {}, now = new Date(), q?: Queryable): Promise<Counter[]> {
  const db = q ?? (await getDb());
  const { from, to, prevFrom } = periodRange(period, now);
  const filtered = Boolean(filter.dimension && filter.value);
  const out: Counter[] = [];
  for (const metric of [...COUNT_METRICS, "session_seconds"]) {
    const cur = await sumMetric(db, metric, from, to, false, filter);
    const prev = await sumMetric(db, metric, prevFrom, from, false, filter);
    const sim = await sumMetric(db, metric, from, to, true, filter);
    const key = (which: string) => `${metric}|${period}|${to.toISOString().slice(0, 10)}|${which}|${filter.dimension ?? ""}=${filter.value ?? ""}`;
    const current = protect(cur, { breakdown: false, filtered, cellKey: key("cur") });
    const previous = protect(prev, { breakdown: false, filtered, cellKey: key("prev") });
    const trendPct = current.value !== null && previous.value ? Math.round(((current.value - previous.value) / previous.value) * 1000) / 10 : null;
    out.push({ metric, current, previous, trendPct, simulated: protect(sim, { breakdown: false, filtered, cellKey: key("sim") }) });
  }
  return out;
}

export interface DetailRow {
  key: string;
  current: Cell;
  previous: Cell;
  simulated: Cell;
}
export interface DetailReport {
  metric: string;
  groupBy: Dimension | "day";
  rows: DetailRow[];
  total: number;
  page: number;
  pageSize: number;
  generatedAt: string;
}

/** Breakdown of one metric by day or by one dimension, optionally with one filter on a different dimension. */
export async function detail(
  input: { metric: string; groupBy: Dimension | "day"; period: Period; filter?: ReportFilter; sort?: "key" | "value"; dir?: "asc" | "desc"; page?: number; pageSize?: number },
  now = new Date(),
  q?: Queryable,
): Promise<DetailReport> {
  const db = q ?? (await getDb());
  if (!["country", "language", "channel", "day"].includes(input.groupBy)) throw new Error("invalid groupBy");
  if (![...COUNT_METRICS, "session_seconds"].includes(input.metric as MetricName)) throw new Error("invalid metric");
  const filter = input.filter ?? {};
  assertDim(filter.dimension);
  if (filter.dimension && filter.dimension === input.groupBy) throw new Error("filter and breakdown must use different dimensions");
  const { from, to, prevFrom } = periodRange(input.period, now);
  const keyExpr = input.groupBy === "day" ? "to_char(date_trunc('day', bucket_start AT TIME ZONE 'UTC'), 'YYYY-MM-DD')" : input.groupBy;
  const run = async (a: Date, b: Date, simulated: boolean) => {
    const params: unknown[] = [input.metric, a.toISOString(), b.toISOString(), simulated];
    let where = "";
    if (filter.dimension && filter.value) {
      params.push(filter.value);
      where = ` AND ${filter.dimension} = $5`;
    }
    const r = await db.query<{ k: string; total: number }>(`SELECT ${keyExpr} AS k, SUM(value) AS total FROM usage_buckets WHERE metric = $1 AND bucket_start >= $2 AND bucket_start < $3 AND simulated = $4${where} GROUP BY 1`, params);
    return new Map(r.rows.map((x) => [String(x.k), Number(x.total)]));
  };
  const cur = await run(from, to, false);
  const sim = await run(from, to, true);
  const prev = input.groupBy === "day" ? new Map<string, number>() : await run(prevFrom, from, false);
  const filtered = Boolean(filter.dimension && filter.value);
  const keys = new Set([...cur.keys(), ...sim.keys(), ...prev.keys()]);
  const cellKey = (which: string, k: string) => `${input.metric}|${input.period}|${to.toISOString().slice(0, 10)}|${which}|${input.groupBy}=${k}|${filter.dimension ?? ""}=${filter.value ?? ""}`;
  let rows: DetailRow[] = [...keys].map((key) => ({
    key,
    current: protect(cur.get(key) ?? 0, { breakdown: true, filtered, cellKey: cellKey("cur", key) }),
    previous: input.groupBy === "day" ? { value: null, status: "unavailable" as const } : protect(prev.get(key) ?? 0, { breakdown: true, filtered, cellKey: cellKey("prev", key) }),
    simulated: protect(sim.get(key) ?? 0, { breakdown: true, filtered, cellKey: cellKey("sim", key) }),
  }));
  const dir = input.dir === "asc" ? 1 : -1;
  if ((input.sort ?? (input.groupBy === "day" ? "key" : "value")) === "key") rows.sort((a, b) => a.key.localeCompare(b.key) * dir);
  else rows.sort((a, b) => ((a.current.value ?? -1) - (b.current.value ?? -1)) * dir || a.key.localeCompare(b.key));
  const total = rows.length;
  const pageSize = Math.min(100, Math.max(5, input.pageSize ?? 25));
  const page = Math.max(1, input.page ?? 1);
  rows = rows.slice((page - 1) * pageSize, page * pageSize);
  return { metric: input.metric, groupBy: input.groupBy, rows, total, page, pageSize, generatedAt: new Date().toISOString() };
}

export interface LatencyRow {
  metric: string;
  p50: number | null;
  p95: number | null;
  samples: number;
  simulatedSamples: number;
}
export async function latencyReport(period: Period, now = new Date(), q?: Queryable): Promise<LatencyRow[]> {
  const db = q ?? (await getDb());
  const { from, to } = periodRange(period, now);
  const r = await db.query<{ metric: string; le_ms: number; simulated: boolean; count: number }>("SELECT metric, le_ms, simulated, SUM(count) AS count FROM latency_histograms WHERE bucket_start >= $1 AND bucket_start < $2 GROUP BY 1,2,3", [from.toISOString(), to.toISOString()]);
  const metrics = [...new Set(r.rows.map((x) => x.metric))].sort();
  return metrics.map((metric) => {
    const live = r.rows.filter((x) => x.metric === metric && !x.simulated);
    const simulated = r.rows.filter((x) => x.metric === metric && x.simulated);
    return { metric, p50: percentileFromHistogram(live, 0.5), p95: percentileFromHistogram(live, 0.95), samples: live.reduce((n, x) => n + Number(x.count), 0), simulatedSamples: simulated.reduce((n, x) => n + Number(x.count), 0) };
  });
}

export interface SpendReport {
  byProvider: { provider: string; unit: string; quantity: number; costMicroUsd: number; status: string; priced: boolean }[];
  totalMicroUsd: number;
  simulatedQuantity: number;
  sessionMinutes: number;
  sessions: number;
  costPerMinuteMicroUsd: number | null;
  costPerSessionMicroUsd: number | null;
  forecastMonthMicroUsd: number | null;
}
export async function spendReport(now = new Date(), q?: Queryable): Promise<SpendReport> {
  const db = q ?? (await getDb());
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const r = await db.query<{ provider: string; unit: string; simulated: boolean; quantity: number; cost: number; status: string; priced: number }>(
    `SELECT provider, unit, simulated, SUM(quantity) AS quantity, SUM(cost_micro_usd) AS cost, MAX(status) AS status, COUNT(price_version_id) AS priced
     FROM cost_buckets WHERE bucket_start >= $1 AND bucket_start < $2 GROUP BY 1,2,3 ORDER BY 1,2`,
    [monthStart.toISOString(), next.toISOString()],
  );
  const live = r.rows.filter((x) => !x.simulated);
  const totalMicroUsd = live.reduce((n, x) => n + Number(x.cost), 0);
  const seconds = await sumMetric(db, "session_seconds", monthStart, next, false, {});
  const sessions = await sumMetric(db, "session_ended", monthStart, next, false, {});
  const sessionMinutes = seconds / 60;
  const elapsedDays = Math.max(1 / 24, (now.getTime() - monthStart.getTime()) / 86_400_000);
  const daysInMonth = (next.getTime() - monthStart.getTime()) / 86_400_000;
  return {
    byProvider: live.map((x) => ({ provider: x.provider, unit: x.unit, quantity: Number(x.quantity), costMicroUsd: Number(x.cost), status: x.status, priced: Number(x.priced) > 0 })),
    totalMicroUsd,
    simulatedQuantity: r.rows.filter((x) => x.simulated).reduce((n, x) => n + Number(x.quantity), 0),
    sessionMinutes,
    sessions,
    costPerMinuteMicroUsd: sessionMinutes >= 1 && totalMicroUsd > 0 ? Math.round(totalMicroUsd / sessionMinutes) : null,
    costPerSessionMicroUsd: sessions >= 1 && totalMicroUsd > 0 ? Math.round(totalMicroUsd / sessions) : null,
    forecastMonthMicroUsd: totalMicroUsd > 0 ? Math.round((totalMicroUsd / elapsedDays) * daysInMonth) : null,
  };
}

const csvCell = (v: string | number | null): string => {
  if (v === null) return "";
  let s = String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // spreadsheet formula injection
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** CSV export of a detail report. Contains aggregates only, with the same suppression as the screen. */
export function detailToCsv(report: DetailReport): string {
  const lines = [["key", "current", "current_status", "previous", "previous_status", "simulated", "simulated_status"].join(",")];
  for (const row of report.rows) {
    lines.push([row.key, row.current.value, row.current.status, row.previous.value, row.previous.status, row.simulated.value, row.simulated.status].map(csvCell).join(","));
  }
  lines.push(`# metric=${report.metric} group_by=${report.groupBy} generated_at=${report.generatedAt} suppression=k<${K_THRESHOLD} perturbation=+-${MAX_PERTURBATION}`);
  return lines.join("\n") + "\n";
}
