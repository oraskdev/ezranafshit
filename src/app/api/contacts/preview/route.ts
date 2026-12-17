import { z } from "zod";
import { getFlags } from "@/config/flags";
import { previewMessage } from "@/contacts";
import { requireAccount } from "@/lib/account-http";
import { contactError } from "@/lib/contact-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";
const schema = z.object({ contactId: z.string().uuid(), body: z.string().min(1).max(1000), includeLocation: z.boolean().default(false), idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{8,80}$/) });

/** Step 1 of 2. Nothing is sent. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return json({ preview: await previewMessage(auth.account.id, body.data, (await getFlags()).messaging) });
  } catch (e) {
    return contactError(e);
  }
}
