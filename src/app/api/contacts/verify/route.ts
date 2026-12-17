import { z } from "zod";
import { verifyContact } from "@/contacts";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { clientKey, rateLimit } from "@/security/ratelimit";

export const dynamic = "force-dynamic";
const schema = z.object({ token: z.string().min(10).max(100) });

/**
 * The prospective contact's own confirmation. It is a POST behind a button, so mail scanners
 * and link prefetchers that merely open the link cannot confirm on the person's behalf.
 */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const rl = await rateLimit({ name: "contact_verify", limit: 20, windowSec: 600 }, clientKey(req.headers));
  if (!rl.ok) return fail("rate_limited", 429);
  const body = await readJson(req, schema, 1000);
  if (!body.ok) return body.response;
  return json({ verified: await verifyContact(body.data.token) });
}
