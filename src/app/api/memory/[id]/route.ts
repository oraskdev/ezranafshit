import { z } from "zod";
import { requireAccount } from "@/lib/account-http";
import { fail, json, readJson, sameOrigin } from "@/lib/http";
import { MemoryError, deleteMemory, updateMemory } from "@/memory";

export const dynamic = "force-dynamic";
const schema = z.object({ text: z.string().min(1).max(600) });
const UUID = /^[0-9a-f-]{36}$/i;

function mapError(e: unknown): Response {
  if (e instanceof MemoryError) {
    if (e.code === "not_found") return fail("not_found", 404);
    if (e.code === "consent_required") return fail("forbidden", 403, { detail: e.code });
    return fail("bad_request", 400, { detail: e.code });
  }
  throw e;
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("not_found", 404);
  const body = await readJson(req, schema);
  if (!body.ok) return body.response;
  try {
    await updateMemory(auth.account.id, id, body.data.text);
    return json({ ok: true });
  } catch (e) {
    return mapError(e);
  }
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const { id } = await ctx.params;
  if (!UUID.test(id)) return fail("not_found", 404);
  try {
    await deleteMemory(auth.account.id, id);
    return json({ deleted: true });
  } catch (e) {
    return mapError(e);
  }
}
