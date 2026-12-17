import { z } from "zod";
import { getFlags } from "@/config/flags";
import { confirmAndSend } from "@/contacts";
import { requireAccount } from "@/lib/account-http";
import { contactError } from "@/lib/contact-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { RATE_RULES, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({
  messageId: z.string().uuid(),
  body: z.string().min(1).max(1000),
  confirmed: z.literal(true),
  locale: z.enum(["he", "en", "ar", "ru"]),
  location: z.object({ lat: z.number().min(-90).max(90), lon: z.number().min(-180).max(180), accuracyM: z.number().optional() }).nullable().default(null),
});

/** Step 2 of 2: explicit final confirmation (`confirmed: true`). Repeats never deliver twice. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const rl = await rateLimit(RATE_RULES.contactSend, auth.account.id);
  if (!rl.ok) return fail("rate_limited", 429, {}, { "retry-after": String(rl.retryAfterSec) });
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return json({ result: await confirmAndSend(auth.account.id, body.data, (await getFlags()).messaging) });
  } catch (e) {
    return contactError(e);
  }
}
