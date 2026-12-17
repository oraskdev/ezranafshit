import { z } from "zod";
import { getFlags } from "@/config/flags";
import { requireAccount } from "@/lib/account-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { MemoryError, addMemory, listMemories } from "@/memory";

export const dynamic = "force-dynamic";
const schema = z.object({ text: z.string().min(1).max(600) });

export async function GET(req: Request) {
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  return json({ memories: await listMemories(auth.account.id) });
}

export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  if (!(await getFlags()).memory) return fail("feature_disabled", 503);
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  try {
    return json({ memory: await addMemory(auth.account.id, body.data.text) }, { status: 201 });
  } catch (e) {
    if (e instanceof MemoryError) return fail(e.code === "consent_required" ? "forbidden" : "bad_request", e.code === "consent_required" ? 403 : 400, { detail: e.code });
    throw e;
  }
}
