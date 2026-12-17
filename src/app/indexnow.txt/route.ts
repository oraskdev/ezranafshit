import { getEnv } from "@/config/env";
import { indexingAllowed } from "@/content/seo";

export const dynamic = "force-dynamic";

/**
 * IndexNow key file. Search engines that support IndexNow (Bing, Yandex and others) fetch it to confirm that a
 * list of changed pages really comes from this site. The key is public by design; it proves control of the host.
 */
export async function GET() {
  const key = getEnv().INDEXNOW_KEY;
  if (!key || !indexingAllowed()) return new Response("Not found", { status: 404 });
  return new Response(key, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
