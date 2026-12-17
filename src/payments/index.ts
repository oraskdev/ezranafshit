import { createHmac } from "node:crypto";
import { getEnv } from "@/config/env";
import { getDb, type Db, type Queryable } from "@/db";
import { randomToken, safeEqual, sha256 } from "@/security/crypto";

/**
 * Donations. Card data never touches this application: checkout happens on fields hosted
 * by the payment provider. This module creates checkouts, verifies signed webhooks,
 * de-duplicates them, and applies events in a way that is safe under replay and
 * out-of-order delivery. Finance rows never reference accounts, sessions or usage.
 */
export type DonationKind = "one_time" | "recurring";
export type DonationStatus = "pledged" | "received" | "refunded" | "canceled" | "failed";
export const SUPPORTED_CURRENCIES = ["ILS", "USD", "EUR"] as const;
export const MIN_AMOUNT_MINOR = 500;
export const MAX_AMOUNT_MINOR = 5_000_000;

export interface PaymentEvent {
  id: string;
  type: "checkout.pledged" | "payment.received" | "payment.failed" | "payment.refunded" | "subscription.canceled";
  providerRef: string;
  kind: DonationKind;
  amountMinor: number;
  currency: string;
  /** Refunded amount for refund events (defaults to the full amount). */
  refundedMinor?: number;
  occurredAt: string;
}

export interface PaymentProvider {
  id: string;
  sandbox: boolean;
  createCheckout(input: { kind: DonationKind; amountMinor: number; currency: string; idempotencyKey: string }): Promise<{ providerRef: string; checkoutUrl: string }>;
  verifyWebhook(rawBody: string, signatureHeader: string | null, now?: number): PaymentEvent;
}

export class WebhookError extends Error {
  readonly kind = "WebhookError";
  constructor(public readonly code: "missing_signature" | "bad_signature" | "stale_timestamp" | "bad_payload") {
    super(code);
  }
}
/**
 * Type guards by tag instead of `instanceof`: singletons kept on globalThis can be created by
 * one server bundle and used by another, where the class identity differs.
 */
export function isWebhookError(e: unknown): e is WebhookError {
  return typeof e === "object" && e !== null && (e as { kind?: string }).kind === "WebhookError";
}
export function isSandboxProvider(p: PaymentProvider): p is SandboxProvider {
  return p.id === "sandbox" && typeof (p as { buildEvent?: unknown }).buildEvent === "function";
}

export const WEBHOOK_TOLERANCE_SEC = 300;

export function signPayload(secret: string, rawBody: string, timestampSec: number): string {
  const v1 = createHmac("sha256", secret).update(`${timestampSec}.${rawBody}`).digest("hex");
  return `t=${timestampSec},v1=${v1}`;
}

/** Verifies a `t=<unix>,v1=<hex>` signature (the scheme used by the sandbox and by Stripe). */
export function verifySignature(secret: string, rawBody: string, header: string | null, nowMs = Date.now()): void {
  if (!header) throw new WebhookError("missing_signature");
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=") as [string, string]));
  const t = Number(parts.t);
  const v1 = parts.v1;
  if (!Number.isFinite(t) || !v1) throw new WebhookError("missing_signature");
  if (Math.abs(nowMs / 1000 - t) > WEBHOOK_TOLERANCE_SEC) throw new WebhookError("stale_timestamp");
  const expected = createHmac("sha256", secret).update(`${t}.${rawBody}`).digest("hex");
  if (!safeEqual(expected, v1)) throw new WebhookError("bad_signature");
}

function parseEvent(raw: string): PaymentEvent {
  let j: Partial<PaymentEvent>;
  try {
    j = JSON.parse(raw) as Partial<PaymentEvent>;
  } catch {
    throw new WebhookError("bad_payload");
  }
  const okType = ["checkout.pledged", "payment.received", "payment.failed", "payment.refunded", "subscription.canceled"].includes(String(j.type));
  if (!j.id || !okType || !j.providerRef || !j.currency || !Number.isInteger(j.amountMinor) || !j.occurredAt || Number.isNaN(Date.parse(j.occurredAt))) throw new WebhookError("bad_payload");
  if (j.kind !== "one_time" && j.kind !== "recurring") throw new WebhookError("bad_payload");
  return j as PaymentEvent;
}

/** Local sandbox provider. Its "hosted fields" page is served by this app and takes no card data at all. */
export class SandboxProvider implements PaymentProvider {
  id = "sandbox";
  sandbox = true;
  constructor(
    private readonly secret: string,
    private readonly baseUrl: string,
  ) {}
  async createCheckout(input: { kind: DonationKind; amountMinor: number; currency: string; idempotencyKey: string }) {
    const providerRef = `sbx_${sha256(input.idempotencyKey).slice(0, 24)}`;
    const q = new URLSearchParams({ kind: input.kind, amount: String(input.amountMinor), currency: input.currency });
    return { providerRef, checkoutUrl: `${this.baseUrl}/donate/sandbox/${providerRef}?${q.toString()}` };
  }
  verifyWebhook(rawBody: string, signatureHeader: string | null, now = Date.now()) {
    verifySignature(this.secret, rawBody, signatureHeader, now);
    return parseEvent(rawBody);
  }
  /** Builds a signed sandbox event, as the provider would deliver it. */
  buildEvent(event: Omit<PaymentEvent, "id"> & { id?: string }, at = Date.now()): { body: string; signature: string } {
    const body = JSON.stringify({ id: event.id ?? `evt_${randomToken(12)}`, ...event });
    return { body, signature: signPayload(this.secret, body, Math.floor(at / 1000)) };
  }
}

/** Stripe adapter (hosted Checkout). Disabled unless FLAG_PAYMENTS and, for real charges, FLAG_LIVE_PAYMENTS are on. */
export class StripeProvider implements PaymentProvider {
  id = "stripe";
  sandbox: boolean;
  constructor(
    private readonly secretKey: string,
    private readonly webhookSecret: string,
    private readonly baseUrl: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.sandbox = secretKey.startsWith("sk_test_");
  }
  async createCheckout(input: { kind: DonationKind; amountMinor: number; currency: string; idempotencyKey: string }) {
    const form = new URLSearchParams();
    form.set("mode", input.kind === "recurring" ? "subscription" : "payment");
    form.set("success_url", `${this.baseUrl}/donate?status=thanks`);
    form.set("cancel_url", `${this.baseUrl}/donate?status=canceled`);
    form.set("line_items[0][quantity]", "1");
    form.set("line_items[0][price_data][currency]", input.currency.toLowerCase());
    form.set("line_items[0][price_data][unit_amount]", String(input.amountMinor));
    form.set("line_items[0][price_data][product_data][name]", "Donation");
    if (input.kind === "recurring") form.set("line_items[0][price_data][recurring][interval]", "month");
    form.set("metadata[kind]", input.kind);
    const res = await this.fetchImpl("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers: { authorization: `Bearer ${this.secretKey}`, "content-type": "application/x-www-form-urlencoded", "idempotency-key": input.idempotencyKey },
      body: form,
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`stripe_http_${res.status}`);
    const json = (await res.json()) as { id?: string; url?: string };
    if (!json.id || !json.url) throw new Error("stripe_bad_response");
    return { providerRef: json.id, checkoutUrl: json.url };
  }
  verifyWebhook(rawBody: string, signatureHeader: string | null, now = Date.now()): PaymentEvent {
    verifySignature(this.webhookSecret, rawBody, signatureHeader, now);
    let j: { id?: string; type?: string; created?: number; data?: { object?: Record<string, unknown> } };
    try {
      j = JSON.parse(rawBody);
    } catch {
      throw new WebhookError("bad_payload");
    }
    const obj = j.data?.object ?? {};
    const map: Record<string, PaymentEvent["type"]> = {
      "checkout.session.completed": "payment.received",
      "checkout.session.async_payment_failed": "payment.failed",
      "checkout.session.expired": "payment.failed",
      "charge.refunded": "payment.refunded",
      "customer.subscription.deleted": "subscription.canceled",
      "invoice.paid": "payment.received",
    };
    const type = map[String(j.type)];
    if (!j.id || !type || typeof obj.id !== "string") throw new WebhookError("bad_payload");
    const amount = Number(obj.amount_total ?? obj.amount_paid ?? obj.amount ?? 0);
    return {
      id: j.id,
      type,
      providerRef: obj.id,
      kind: obj.mode === "subscription" || j.type === "invoice.paid" || j.type === "customer.subscription.deleted" ? "recurring" : "one_time",
      amountMinor: Math.max(1, Math.trunc(amount)),
      currency: String(obj.currency ?? "usd").toUpperCase(),
      refundedMinor: obj.amount_refunded !== undefined ? Number(obj.amount_refunded) : undefined,
      occurredAt: new Date((j.created ?? Math.floor(now / 1000)) * 1000).toISOString(),
    };
  }
}

declare global {
  var __hfyPayments: PaymentProvider | undefined;
}
export function getPaymentProvider(): PaymentProvider {
  if (!globalThis.__hfyPayments) {
    const env = getEnv();
    const secret = env.PAYMENT_WEBHOOK_SECRET ?? (env.APP_ENV === "production" || env.APP_ENV === "staging" ? "" : "dev-webhook-secret");
    if (!secret) throw new Error("PAYMENT_WEBHOOK_SECRET is not configured");
    globalThis.__hfyPayments = env.PAYMENT_PROVIDER === "stripe" ? new StripeProvider(env.STRIPE_SECRET_KEY!, secret, env.APP_BASE_URL) : new SandboxProvider(secret, env.APP_BASE_URL);
  }
  return globalThis.__hfyPayments;
}
export function setPaymentProviderForTests(p: PaymentProvider | undefined) {
  globalThis.__hfyPayments = p;
}

const RANK: Record<DonationStatus, number> = { pledged: 0, failed: 1, received: 2, canceled: 3, refunded: 4 };
const STATUS_FOR: Record<PaymentEvent["type"], DonationStatus> = {
  "checkout.pledged": "pledged",
  "payment.received": "received",
  "payment.failed": "failed",
  "payment.refunded": "refunded",
  "subscription.canceled": "canceled",
};

export interface ApplyResult {
  duplicate: boolean;
  status: DonationStatus;
  changed: boolean;
}

/**
 * Applies a verified event exactly once.
 * - Replay: the (provider, event id) pair is unique; a repeat is acknowledged and ignored.
 * - Out of order: a status only moves forward in rank (pledged < failed < received < canceled < refunded),
 *   so a late "received" cannot undo a refund and a late "pledged" cannot undo a payment.
 */
export async function applyEvent(provider: PaymentProvider, event: PaymentEvent, rawBody: string, db?: Db): Promise<ApplyResult> {
  const database = db ?? (await getDb());
  return database.tx(async (q: Queryable) => {
    const ins = await q.query("INSERT INTO finance.webhook_events (provider, event_id, payload_sha256) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [provider.id, event.id, sha256(rawBody)]);
    const next = STATUS_FOR[event.type];
    if (ins.rowCount === 0) {
      const cur = await q.query<{ status: DonationStatus }>("SELECT status FROM finance.donations WHERE provider = $1 AND provider_ref = $2", [provider.id, event.providerRef]);
      return { duplicate: true, status: cur.rows[0]?.status ?? next, changed: false };
    }
    const cur = await q.query<{ id: string; status: DonationStatus; amount_minor: number }>("SELECT id, status, amount_minor FROM finance.donations WHERE provider = $1 AND provider_ref = $2 FOR UPDATE", [provider.id, event.providerRef]);
    const row = cur.rows[0];
    if (!row) {
      await q.query(
        "INSERT INTO finance.donations (provider, provider_ref, kind, amount_minor, currency, status, refunded_minor, sandbox, last_event_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [provider.id, event.providerRef, event.kind, event.amountMinor, event.currency, next, next === "refunded" ? (event.refundedMinor ?? event.amountMinor) : 0, provider.sandbox, event.occurredAt],
      );
      return { duplicate: false, status: next, changed: true };
    }
    if (RANK[next] <= RANK[row.status]) return { duplicate: false, status: row.status, changed: false };
    await q.query("UPDATE finance.donations SET status = $1, refunded_minor = $2, last_event_at = GREATEST(last_event_at, $3::timestamptz) WHERE id = $4", [
      next,
      next === "refunded" ? Math.min(row.amount_minor, event.refundedMinor ?? row.amount_minor) : 0,
      event.occurredAt,
      row.id,
    ]);
    return { duplicate: false, status: next, changed: true };
  });
}

export interface FundingSummary {
  currency: string;
  pledgedMinor: number;
  receivedMinor: number;
  refundedMinor: number;
  netReceivedMinor: number;
  allocatedMinor: number;
  consumedMinor: number;
  availableMinor: number;
  donationsCount: number;
  sandboxOnly: boolean;
}

/** Pledged, received, allocated and consumed are separate ledgers and are never merged. */
export async function fundingSummary(currency: string, includeSandbox: boolean, q?: Queryable): Promise<FundingSummary> {
  const db = q ?? (await getDb());
  const d = await db.query<{ pledged: number; received: number; refunded: number; n: number; live: number }>(
    `SELECT COALESCE(SUM(amount_minor) FILTER (WHERE status = 'pledged'),0) AS pledged,
            COALESCE(SUM(amount_minor) FILTER (WHERE status IN ('received','refunded')),0) AS received,
            COALESCE(SUM(refunded_minor) FILTER (WHERE status = 'refunded'),0) AS refunded,
            count(*)::int AS n,
            (count(*) FILTER (WHERE sandbox = false))::int AS live
     FROM finance.donations WHERE currency = $1 AND ($2 OR sandbox = false)`,
    [currency, includeSandbox],
  );
  const s = await db.query<{ pledged: number; received: number }>(
    `SELECT COALESCE(SUM(amount_minor) FILTER (WHERE status = 'pledged'),0) AS pledged, COALESCE(SUM(amount_minor) FILTER (WHERE status = 'received'),0) AS received
     FROM finance.sponsorships WHERE currency = $1`,
    [currency],
  );
  // A grant is pledged once awarded and counted as received only when it reaches reporting or closing.
  const g = await db.query<{ awarded: number; pledged: number }>(
    "SELECT COALESCE(SUM(amount_minor) FILTER (WHERE stage IN ('reporting','closed')),0) AS awarded, COALESCE(SUM(amount_minor) FILTER (WHERE stage = 'awarded'),0) AS pledged FROM finance.grants WHERE currency = $1",
    [currency],
  );
  const a = await db.query<{ total: number }>("SELECT COALESCE(SUM(amount_minor),0) AS total FROM finance.allocations WHERE currency = $1", [currency]);
  const c = await db.query<{ total: number }>("SELECT COALESCE(SUM(consumed_minor),0) AS total FROM finance.consumption WHERE currency = $1", [currency]);
  const row = d.rows[0]!;
  const received = Number(row.received) + Number(s.rows[0]!.received) + Number(g.rows[0]!.awarded);
  const refunded = Number(row.refunded);
  const net = received - refunded;
  const consumed = Number(c.rows[0]!.total);
  return {
    currency,
    pledgedMinor: Number(row.pledged) + Number(s.rows[0]!.pledged) + Number(g.rows[0]!.pledged),
    receivedMinor: received,
    refundedMinor: refunded,
    netReceivedMinor: net,
    allocatedMinor: Number(a.rows[0]!.total),
    consumedMinor: consumed,
    availableMinor: Math.max(0, net - consumed),
    donationsCount: row.n,
    sandboxOnly: row.n > 0 && row.live === 0,
  };
}

/** Funded minutes are derived from measured cost only. Without a measured cost the answer is "unavailable", never a guess. */
export function fundedMinutes(availableUsdMicro: number, measuredCostPerMinuteMicroUsd: number | null): number | null {
  if (!measuredCostPerMinuteMicroUsd || measuredCostPerMinuteMicroUsd <= 0) return null;
  return Math.floor(availableUsdMicro / measuredCostPerMinuteMicroUsd);
}
