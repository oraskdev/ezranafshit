import { z } from "zod";
import { ACTIONS, ActionError, runAction, type ActionName } from "@/admin/actions";
import { requireAdminApi } from "@/admin/guard";
import { fail, json, readJson, sameOrigin } from "@/lib/http";

export const dynamic = "force-dynamic";
const schema = z.object({ action: z.string().max(40), input: z.unknown() });

/** Single entry point for admin mutations: origin check, role check, fresh re-authentication, audit. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return fail("invalid_origin", 403);
  const body = await readJson(req, schema, 20_000);
  if (!body.ok) return body.response;
  if (!(body.data.action in ACTIONS)) return fail("not_found", 404);
  const name = body.data.action as ActionName;
  const auth = await requireAdminApi(req, ACTIONS[name].permission);
  if (!auth.ok) return auth.response;
  try {
    return json({ result: await runAction(name, body.data.input, auth.identity) });
  } catch (e) {
    if (e instanceof ActionError) return fail(e.status === 404 ? "not_found" : e.status === 409 ? "conflict" : "bad_request", e.status, { detail: e.code });
    throw e;
  }
}
