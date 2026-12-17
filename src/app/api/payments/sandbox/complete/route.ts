import { z } from "zod";
import { getFlags } from "@/config/flags";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { SUPPORTED_CURRENCIES, SandboxProvider, applyEvent, getPaymentProvider } from "@/payments";

export const dynamic = "force-dynamic";
const schema = z.object({
  providerRef: z.string().regex(/^sbx_[a-f0-9]{24}$/),
  outcome: z.enum(["success", "failure", "refund", "cancel_subscription"]),
  kind: z.enum(["one_time", "recurring"]),
  amountMinor: z.number().int().min(1).max(5_000_000),
  currency: z.enum(SUPPORTED_CURRENCIES),
});

/**
 * Sandbox only: plays the role of the payment provider by building a signed event and
 * running it through the exact webhook verification and application path.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const flags = await getFlags();
  const provider = getPaymentProvider();
  if (!flags.payments || !(provider instanceof SandboxProvider)) return fail("feature_disabled", 503);
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  const type = { success: "payment.received", failure: "payment.failed", refund: "payment.refunded", cancel_subscription: "subscription.canceled" }[body.data.outcome] as "payment.received";
  const { body: raw, signature } = provider.buildEvent({ type, providerRef: body.data.providerRef, kind: body.data.kind, amountMinor: body.data.amountMinor, currency: body.data.currency, occurredAt: new Date().toISOString() });
  const event = provider.verifyWebhook(raw, signature);
  const result = await applyEvent(provider, event, raw);
  return json({ status: result.status, duplicate: result.duplicate, sandbox: true });
}
