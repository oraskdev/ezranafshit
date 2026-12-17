import { json, requireGuest } from "@/lib/http";
import { sessionExpiry } from "@/session/store";

export const dynamic = "force-dynamic";

/** Read-only: reports when the session will expire. Does not extend it. */
export async function GET(req: Request) {
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  return json({ ...sessionExpiry(auth.session), epoch: auth.session.epoch, safetyState: auth.session.safety.state });
}
