// Crawls every address in the live sitemap as Googlebot and lists search problems: tsx/node scripts/seo-audit.mjs https://ezranafshit.com
const SITE = process.argv[2] ?? "https://ezranafshit.com";
const UA = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const get = async (u, opts = {}) => { const t0 = Date.now(); const r = await fetch(u, { headers: { "user-agent": UA }, redirect: "manual", ...opts }); const body = r.status < 300 ? await r.text() : ""; return { r, body, ms: Date.now() - t0 }; };
const xml = (await get(`${SITE}/sitemap.xml`)).body;
const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
const alt = {}; for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) { const loc = /<loc>([^<]+)/.exec(m[1])[1].replace(/&amp;/g, "&"); alt[loc] = Object.fromEntries([...m[1].matchAll(/hreflang="([^"]+)" href="([^"]+)"/g)].map((x) => [x[1], x[2].replace(/&amp;/g, "&")])); }
const issues = []; const pages = []; const titles = {}; const descs = {}; const links = new Set();
const attr = (tag, name) => (new RegExp(`${name}="([^"]*)"`).exec(tag) ?? [])[1];
for (const u of urls) {
  const { r, body, ms } = await get(u);
  const p = { u, status: r.status, ms };
  if (r.status !== 200) { issues.push(`${u}: status ${r.status}`); continue; }
  const head = body.slice(0, body.indexOf("</head>") > 0 ? body.indexOf("</head>") : 200000);
  const title = (/<title>([^<]*)<\/title>/.exec(body) ?? [])[1] ?? "";
  const desc = attr((/<meta name="description"[^>]*>/.exec(body) ?? [""])[0], "content") ?? "";
  const canon = attr((/<link rel="canonical"[^>]*>/.exec(body) ?? [""])[0], "href");
  const robots = attr((/<meta name="robots"[^>]*>/.exec(body) ?? [""])[0], "content");
  const htmlLang = (/<html lang="([^"]+)"/.exec(body) ?? [])[1];
  const h1 = [...body.matchAll(/<h1[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1].replace(/<[^>]+>/g, ""));
  const hl = Object.fromEntries([...body.matchAll(/<link rel="alternate" hrefLang="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2].replace(/&amp;/g, "&")]));
  const og = attr((/<meta property="og:image"[^>]*>/.exec(body) ?? [""])[0], "content");
  const ld = [...body.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)].map((m) => { try { return JSON.parse(m[1]); } catch { issues.push(`${u}: invalid JSON-LD`); return null; } });
  const imgs = [...body.matchAll(/<img [^>]*>/g)].filter((m) => !/alt="/.test(m[0]));
  for (const m of body.matchAll(/href="(\/[^"#]*)"/g)) links.add(m[1].replace(/&amp;/g, "&"));
  const words = body.replace(/<script[\s\S]*?<\/script>/g, " ").replace(/<style[\s\S]*?<\/style>/g, " ").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  Object.assign(p, { title, tl: title.length, desc: desc.length, canon, robots, htmlLang, h1: h1.length, hl: Object.keys(hl).length, og: !!og, ld: ld.length, words });
  pages.push(p);
  (titles[title] ??= []).push(u); (descs[desc] ??= []).push(u);
  if (!title) issues.push(`${u}: no title`); else if (title.length > 95) issues.push(`${u}: title ${title.length} chars`);
  if (!desc) issues.push(`${u}: no meta description`); else if (desc.length < 70 || desc.length > 160) issues.push(`${u}: description ${desc.length} chars`);
  if (!canon) issues.push(`${u}: no canonical`); else if (canon !== u && canon !== u.replace(/\/$/, "")) issues.push(`${u}: canonical -> ${canon}`);
  if (!robots || !/index, follow/.test(robots)) issues.push(`${u}: robots ${robots}`);
  if (h1.length !== 1) issues.push(`${u}: ${h1.length} h1`);
  if (!og) issues.push(`${u}: no og:image`);
  if (imgs.length) issues.push(`${u}: ${imgs.length} img without alt`);
  if (ms > 2500) issues.push(`${u}: slow ${ms} ms`);
  // hreflang reciprocity with the sitemap
  for (const [lang, href] of Object.entries(alt[u] ?? {})) if (hl[lang] && hl[lang] !== href) issues.push(`${u}: hreflang ${lang} page=${hl[lang]} sitemap=${href}`);
  if (Object.keys(alt[u] ?? {}).length && !Object.keys(hl).length) issues.push(`${u}: no hreflang in page`);
}
for (const [t, us] of Object.entries(titles)) if (us.length > 1) issues.push(`duplicate title (${us.length}): "${t}" e.g. ${us.slice(0, 3).join(" , ")}`);
for (const [d, us] of Object.entries(descs)) if (us.length > 1 && d) issues.push(`duplicate description (${us.length}) e.g. ${us.slice(0, 3).join(" , ")}`);
// internal links
const bad = [];
for (const l of [...links].filter((l) => !l.startsWith("/_next") && !l.startsWith("/brand") && !l.startsWith("/fonts")).slice(0, 400)) { const { r } = await get(SITE + l); if (r.status >= 400) bad.push(`${l} ${r.status}`); }
for (const b of bad) issues.push(`broken internal link ${b}`);
// misc
for (const [u, want] of [["http://ezranafshit.com/", 301], ["https://www.ezranafshit.com/", 301], ["https://ezranafshit.com/resources/he/does-not-exist", 404], ["https://ezranafshit.com/nope", 404], ["https://ezranafshit.com/resources", 200], ["https://ezranafshit.com/help/", 308]]) { const { r } = await get(u); issues.push(`[check] ${u} -> ${r.status} ${r.headers.get("location") ?? ""}`); }
console.log(`pages ${pages.length}, avg ms ${Math.round(pages.reduce((n, p) => n + p.ms, 0) / pages.length)}, max ms ${Math.max(...pages.map((p) => p.ms))}, min words ${Math.min(...pages.map((p) => p.words))}`);
console.log(issues.join("\n"));
console.log(pages.filter((p) => p.words < 300).map((p) => `${p.u} words=${p.words} desc=${p.desc} title=${p.tl}`).join("\n"));
