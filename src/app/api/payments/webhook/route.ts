import { getFlags } from "@/config/flags";
import { fail, json, logEvent } from "@/lib/http";
import { WebhookError, applyEvent, getPaymentProvider } from "@/payments";

export const dynamic = "force-dynamic";

/** Signed provider webhook. Authenticated by signature only; replays and reordering are safe. */
export async function POST(req: Request) {
  const flags = await getFlags();
  if (!flags.payments) return fail("feature_disabled", 503);
  const raw = await req.text();
  if (raw.length > 200_000) return fail("payload_too_large", 413);
  const provider = getPaymentProvider();
  let event;
  try {
    event = provider.verifyWebhook(raw, req.headers.get("x-signature") ?? req.headers.get("stripe-signature"));
  } catch (e) {
    if (e instanceof WebhookError) {
      logEvent("warn", "webhook_rejected", { reason: e.code });
      return fail(e.code === "bad_payload" ? "bad_request" : "unauthenticated", e.code === "bad_payload" ? 400 : 401, { detail: e.code });
    }
    throw e;
  }
  if (!provider.sandbox && !flags.live_payments) return fail("feature_disabled", 503);
  const result = await applyEvent(provider, event, raw);
  return json({ received: true, duplicate: result.duplicate });
}
