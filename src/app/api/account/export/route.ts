import { exportAccount } from "@/consent/accounts";
import { requireAccount } from "@/lib/account-http";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const auth = await requireAccount(req);
  if (!auth.ok) return auth.response;
  const data = await exportAccount(auth.account.id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: { "content-type": "application/json; charset=utf-8", "content-disposition": 'attachment; filename="my-data.json"', "cache-control": "no-store" },
  });
}
