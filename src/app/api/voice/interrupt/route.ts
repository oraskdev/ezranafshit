import { fail, json, requireGuest, sameOrigin } from "@/lib/http";
import { recordLatency, recordMetric } from "@/reporting/metrics";
import { releaseTurnLock } from "@/session/service";
import { saveGuestSession } from "@/session/store";

export const dynamic = "force-dynamic";

/**
 * Barge-in. Bumps the session epoch: everything the server emits for an older epoch is
 * dropped by the client, and the in-flight turn stops synthesising.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  const session = auth.session;
  session.epoch += 1;
  await saveGuestSession(session);
  await releaseTurnLock(session.id);
  const delay = Number(req.headers.get("x-interrupt-delay-ms"));
  if (Number.isFinite(delay) && delay >= 0 && delay < 60_000) void recordLatency("interruption", delay, session.simulated);
  void recordMetric("interruption", 1, { country: session.country, language: session.locale, channel: "voice", simulated: session.simulated });
  return json({ epoch: session.epoch });
}
