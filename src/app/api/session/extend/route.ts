import { fail, json, requireGuest, sameOrigin } from "@/lib/http";
import { saveGuestSession, sessionExpiry } from "@/session/store";

export const dynamic = "force-dynamic";

/** The person chose to stay: resets the inactivity timer (never beyond the hard limit). */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  if (!auth.ok) return auth.response;
  await saveGuestSession(auth.session);
  return json(sessionExpiry(auth.session));
}
