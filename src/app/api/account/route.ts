import { ACCOUNT_COOKIE, deleteAccount, listConsents } from "@/consent/accounts";
import { getFlags } from "@/config/flags";
import { requireAccount } from "@/lib/account-http";
import { fail, json, sameOrigin, setCookie } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAccount(req);
  if (!auth.ok) return json({ account: null });
  const flags = await getFlags();
  return json({ account: { createdAt: auth.account.createdAt, locale: auth.account.locale }, consents: await listConsents(auth.account.id), features: { memory: flags.memory, messaging: flags.messaging } });
}

/** Deletes the account and everything stored for it. */
export async function DELETE(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  await deleteAccount(auth.account.id);
  return json({ deleted: true }, { headers: { "set-cookie": setCookie(ACCOUNT_COOKIE, "", { maxAgeSec: 0 }) } });
}
