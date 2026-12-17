import { revokeContact } from "@/contacts";
import { requireAccount } from "@/lib/account-http";
import { contactError } from "@/lib/contact-http";
import { fail, json, sameOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Revokes the contact. Works even when messaging is switched off: revocation is never blocked. */
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail("not_found", 404);
  try {
    await revokeContact(auth.account.id, id);
    return json({ revoked: true });
  } catch (e) {
    return contactError(e);
  }
}
