import { z } from "zod";
import { getFlags } from "@/config/flags";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { MAX_AMOUNT_MINOR, MIN_AMOUNT_MINOR, SUPPORTED_CURRENCIES, getPaymentProvider } from "@/payments";
import { RATE_RULES, clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({
  kind: z.enum(["one_time", "recurring"]),
  amountMinor: z.number().int().min(MIN_AMOUNT_MINOR).max(MAX_AMOUNT_MINOR),
  currency: z.enum(SUPPORTED_CURRENCIES),
  idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,80}$/),
});

/** Creates a hosted checkout. The request carries no account, no session and no card data. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const flags = await getFlags();
  if (!flags.payments) return fail("feature_disabled", 503, { detail: "payments_disabled" });
  const rl = await rateLimit(RATE_RULES.donate, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429);
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  const provider = getPaymentProvider();
  if (!provider.sandbox && !flags.live_payments) return fail("feature_disabled", 503, { detail: "live_payments_disabled" });
  try {
    const out = await provider.createCheckout(body.data);
    return json({ checkoutUrl: out.checkoutUrl, sandbox: provider.sandbox });
  } catch {
    return fail("unavailable", 503);
  }
}
