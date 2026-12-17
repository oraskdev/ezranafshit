import { z } from "zod";
import { cancelMessage } from "@/contacts";
import { requireAccount } from "@/lib/account-http";
import { contactError } from "@/lib/contact-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";
const schema = z.object({ messageId: z.string().uuid() });

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  try {
    await cancelMessage(auth.account.id, body.data.messageId);
    return json({ canceled: true });
  } catch (e) {
    return contactError(e);
  }
}
