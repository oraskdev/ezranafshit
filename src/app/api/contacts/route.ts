import { z } from "zod";
import { getFlags } from "@/config/flags";
import { enrollContact, listContacts } from "@/contacts";
import { requireAccount } from "@/lib/account-http";
import { contactError } from "@/lib/contact-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";
const schema = z.object({ label: z.string().min(1).max(60), email: z.string().min(3).max(254), locale: z.enum(["he", "en", "ar", "ru"]) });

export async function GET(req: Request) {
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  return json({ contacts: await listContacts(auth.account.id), messagingEnabled: (await getFlags()).messaging });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return json({ contact: await enrollContact(auth.account.id, body.data, (await getFlags()).messaging) }, { status: 201 });
  } catch (e) {
    return contactError(e);
  }
}
