import { z } from "zod";
import { grantConsent, listConsents, revokeConsent } from "@/consent/accounts";
import { requireAccount } from "@/lib/account-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";
const schema = z.object({ kind: z.enum(["memory", "contacts", "location_share"]), granted: z.boolean() });

/** Each permission is granted and revoked separately. Revoking removes the data that depended on it. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  if (body.data.granted) await grantConsent(auth.account.id, body.data.kind);
  else await revokeConsent(auth.account.id, body.data.kind);
  return json({ consents: await listConsents(auth.account.id) });
}
