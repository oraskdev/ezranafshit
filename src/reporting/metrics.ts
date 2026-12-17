import { getDb, type Queryable } from "@/db";
import type { UsageRecord } from "@/providers/types";

/**
 * Aggregate-only measurement. Nothing recorded here carries a session id, an account id,
 * an IP address or any text. Buckets are hourly and keyed only by coarse dimensions.
 */
export type MetricName =
  | "session_started"
  | "session_ended"
  | "session_seconds"
  | "turn"
  | "voice_turn"
  | "safety_state_1"
  | "safety_state_2"
  | "safety_state_3"
  | "safety_state_4"
  | "safety_fail_closed"
  | "output_blocked"
  | "minor_transition"
  | "help_page_view"
  | "help_click"
  | "quick_exit"
  | "disconnect"
  | "interruption"
  | "technical_error"
  | "provider_error"
  | "provider_timeout"
  | "budget_denied"
  | "country_denied"
  | "unpriced_usage"
  | "contact_message_sent"
  | "memory_saved"
  | "account_created"
  | "account_deleted";

export interface Dimensions {
  country?: string;
  language?: string;
  channel?: "text" | "voice" | "none";
  simulated?: boolean;
}

export function hourBucket(d = new Date()): string {
  const x = new Date(d);
  x.setUTCMinutes(0, 0, 0);
  return x.toISOString();
}

const clean = (v: string | undefined, max = 8) => (v && /^[A-Za-z-]{2,8}$/.test(v) ? v.slice(0, max) : "unknown");

export async function recordMetric(metric: MetricName, value = 1, dims: Dimensions = {}, at = new Date(), q?: Queryable): Promise<void> {
  try {
    const db = q ?? (await getDb());
    await db.query(
      `INSERT INTO usage_buckets (bucket_start, country, language, channel, metric, simulated, value)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (bucket_start, country, language, channel, metric, simulated)
       DO UPDATE SET value = usage_buckets.value + EXCLUDED.value`,
      [hourBucket(at), clean(dims.country).toUpperCase(), clean(dims.language).toLowerCase(), dims.channel ?? "none", metric, dims.simulated ?? false, value],
    );
  } catch {
    // Measurement must never break a conversation.
  }
}

export const LATENCY_BUCKETS_MS = [100, 200, 300, 500, 800, 1200, 2000, 3000, 5000, 10000, 2147483647];
export type LatencyMetric = "text_first_token" | "voice_first_audio" | "stt" | "tts_first" | "safety_eval" | "interruption";

export async function recordLatency(metric: LatencyMetric, ms: number, simulated = false, at = new Date(), q?: Queryable): Promise<void> {
  const le = LATENCY_BUCKETS_MS.find((b) => ms <= b) ?? 2147483647;
  try {
    const db = q ?? (await getDb());
    await db.query(
      `INSERT INTO latency_histograms (bucket_start, metric, le_ms, simulated, count) VALUES ($1,$2,$3,$4,1)
       ON CONFLICT (bucket_start, metric, le_ms, simulated) DO UPDATE SET count = latency_histograms.count + 1`,
      [hourBucket(at), metric, le, simulated],
    );
  } catch {
    /* see above */
  }
}

/** Percentile estimate from histogram buckets (upper bound of the bucket that contains the percentile). */
export function percentileFromHistogram(rows: { le_ms: number; count: number }[], p: number): number | null {
  const sorted = [...rows].sort((a, b) => a.le_ms - b.le_ms);
  const total = sorted.reduce((n, r) => n + Number(r.count), 0);
  if (total === 0) return null;
  const target = total * p;
  let acc = 0;
  for (const r of sorted) {
    acc += Number(r.count);
    if (acc >= target) return r.le_ms;
  }
  return sorted[sorted.length - 1]!.le_ms;
}

interface Price {
  id: string;
  price_micro_usd: number;
  per_units: number;
}
declare global {
  var __hfyPriceCache: { at: number; map: Map<string, Price | null> } | undefined;
}
async function priceFor(db: Queryable, provider: string, unit: string, at: Date): Promise<Price | null> {
  const cache = (globalThis.__hfyPriceCache ??= { at: 0, map: new Map() });
  if (Date.now() - cache.at > 60_000) {
    cache.map.clear();
    cache.at = Date.now();
  }
  const key = `${provider}:${unit}:${at.toISOString().slice(0, 10)}`;
  if (cache.map.has(key)) return cache.map.get(key)!;
  const r = await db.query<Price>(
    `SELECT id, price_micro_usd, per_units FROM pricing_versions
     WHERE provider = $1 AND unit = $2 AND effective_from <= $3::date AND (effective_to IS NULL OR effective_to >= $3::date)
     ORDER BY effective_from DESC LIMIT 1`,
    [provider, unit, at.toISOString().slice(0, 10)],
  );
  const price = r.rows[0] ?? null;
  cache.map.set(key, price);
  return price;
}
export function clearPriceCache() {
  globalThis.__hfyPriceCache = undefined;
}

/**
 * Records provider usage units and their estimated cost using the dated price version in force.
 * Usage without a price version is still counted and flagged as unpriced; it is never guessed.
 */
export async function recordUsage(records: UsageRecord[], simulated: boolean, at = new Date(), q?: Queryable): Promise<void> {
  if (records.length === 0) return;
  try {
    const db = q ?? (await getDb());
    for (const rec of records) {
      if (!(rec.quantity > 0)) continue;
      const price = simulated ? null : await priceFor(db, rec.provider, rec.unit, at);
      const cost = price ? Math.round((rec.quantity * price.price_micro_usd) / price.per_units) : 0;
      await db.query(
        `INSERT INTO cost_buckets (bucket_start, provider, unit, simulated, quantity, cost_micro_usd, price_version_id, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,'estimate')
         ON CONFLICT (bucket_start, provider, unit, simulated)
         DO UPDATE SET quantity = cost_buckets.quantity + EXCLUDED.quantity,
                       cost_micro_usd = cost_buckets.cost_micro_usd + EXCLUDED.cost_micro_usd,
                       price_version_id = COALESCE(EXCLUDED.price_version_id, cost_buckets.price_version_id)`,
        [hourBucket(at), rec.provider, rec.unit, simulated, rec.quantity, cost, price?.id ?? null],
      );
      if (!simulated && !price) await recordMetric("unpriced_usage", 1, {}, at, db);
    }
  } catch {
    /* see above */
  }
}
