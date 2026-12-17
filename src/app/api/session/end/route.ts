import { fail, json, requireGuest, sameOrigin } from "@/lib/http";
import { finishSession } from "@/session/service";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireGuest(req);
  // Ending an unknown or expired session is still a success: the content is already unrecoverable.
  if (!auth.ok) return json({ ended: true });
  await finishSession(auth.session);
  return json({ ended: true });
}
