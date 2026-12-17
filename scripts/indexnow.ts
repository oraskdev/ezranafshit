/**
 * Tells IndexNow search engines (Bing, Yandex and others) about every page in the live sitemap.
 * Usage: SITE=https://ezranafshit.com INDEXNOW_KEY=<the key set on the service> tsx scripts/indexnow.ts
 * Only public URLs from the site's own sitemap are sent. Google does not take part in IndexNow; submit the
 * sitemap in Google Search Console instead.
 */
export {};
async function main() {
  const site = (process.env.SITE ?? "").replace(/\/$/, "");
  const key = process.env.INDEXNOW_KEY ?? "";
  if (!/^https:\/\//.test(site) || !/^[A-Za-z0-9-]{8,128}$/.test(key)) throw new Error("set SITE (https) and INDEXNOW_KEY");
  const keyFile = await fetch(`${site}/indexnow.txt`);
  if (!keyFile.ok || (await keyFile.text()).trim() !== key) throw new Error("the site does not serve this key at /indexnow.txt");
  const xml = await (await fetch(`${site}/sitemap.xml`)).text();
  const urls = [...new Set([...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]!.replace(/&amp;/g, "&")))].filter((u) => u.startsWith(site));
  if (urls.length === 0) throw new Error("the sitemap is empty: is indexing switched on?");
  const host = new URL(site).host;
  for (let i = 0; i < urls.length; i += 10_000) {
    const res = await fetch("https://api.indexnow.org/indexnow", {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ host, key, keyLocation: `${site}/indexnow.txt`, urlList: urls.slice(i, i + 10_000) }),
    });
    console.log(`IndexNow: ${urls.slice(i, i + 10_000).length} URLs -> HTTP ${res.status}`);
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
