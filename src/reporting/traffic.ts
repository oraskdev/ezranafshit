import { createHmac, randomBytes } from "node:crypto";
import { getDb, type Queryable } from "@/db";
import { getKv } from "@/session/store";

/**
 * Visitors and page views without any third-party code, cookie or stored identifier.
 *
 * A "visitor" is counted once per day. To know whether a browser was already counted today, a keyed hash of
 * its address and user agent is kept in the volatile store for one day. The key is random, lives only in that
 * store, and expires with the day, so yesterday's hashes cannot be recomputed or linked to today's. The database
 * receives totals only: day, page, source, language, views, visitors.
 */
/** Set on a browser that signed in to the admin console: its visits are not counted, even after signing out. */
export const NO_COUNT_COOKIE = "hfy_nocount";

export const KNOWN_PAGES = ["/", "/help", "/why-ai", "/about", "/privacy", "/accessibility", "/transparency", "/resources", "/settings", "/donate"] as const;

/** Public pages keep their path; conversation and account screens collapse into one label; nothing else is kept. */
export function normalizePath(raw: string): string {
  const path = (raw.split(/[?#]/)[0] ?? "").replace(/\/+$/, "") || "/";
  if ((KNOWN_PAGES as readonly string[]).includes(path)) return path;
  if (/^\/resources\/(he|en|ar|ru)(\/[a-z0-9-]{1,60})?$/.test(path)) return path;
  if (path === "/chat" || path === "/talk") return "(conversation)";
  if (path.startsWith("/admin")) return "(admin)";
  return "(other)";
}

const NAMED_SOURCES: [RegExp, string][] = [
  [/(^|\.)google\.[a-z.]+$/, "google"],
  [/(^|\.)bing\.com$/, "bing"],
  [/(^|\.)(chatgpt\.com|chat\.openai\.com|openai\.com)$/, "chatgpt"],
  [/(^|\.)perplexity\.ai$/, "perplexity"],
  [/(^|\.)claude\.ai$/, "claude"],
  [/(^|\.)copilot\.microsoft\.com$/, "copilot"],
  [/(^|\.)duckduckgo\.com$/, "duckduckgo"],
  [/(^|\.)(yandex\.[a-z.]+|ya\.ru)$/, "yandex"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me)$/, "facebook"],
  [/(^|\.)instagram\.com$/, "instagram"],
  [/(^|\.)(whatsapp\.com|wa\.me)$/, "whatsapp"],
  [/(^|\.)(t\.me|telegram\.org)$/, "telegram"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, "x"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "youtube"],
  [/(^|\.)linkedin\.com$/, "linkedin"],
  [/(^|\.)tiktok\.com$/, "tiktok"],
];

/**
 * Where a visit came from, as a short label. Only the host of the referring page is ever looked at, never its
 * path or query. A campaign tag (`utm_source`) wins when present, because apps and AI assistants often send
 * no referrer and identify themselves that way.
 */
export function classifySource(input: { referrerHost?: string | null; utmSource?: string | null; ownHost: string }): string {
  const utm = (input.utmSource ?? "").toLowerCase().trim();
  if (/^[a-z0-9._-]{1,40}$/.test(utm)) {
    for (const [re, name] of NAMED_SOURCES) if (re.test(utm)) return name;
    return `campaign:${utm}`;
  }
  const host = (input.referrerHost ?? "").toLowerCase().trim().replace(/^www\./, "");
  if (!host) return "direct";
  if (!/^[a-z0-9.-]{1,80}$/.test(host)) return "other";
  if (host === input.ownHost.toLowerCase().replace(/^www\./, "")) return "internal";
  if (host === "gemini.google.com") return "gemini";
  for (const [re, name] of NAMED_SOURCES) if (re.test(host)) return name;
  return `site:${host}`;
}

/**
 * Crawlers, page renderers of search engines and assistants, link previews, monitors and scripts. Many renderers
 * run a full browser (so they execute the page's code) and do not say "bot", hence the long list.
 */
const AUTOMATED =
  /bot\b|bot\/|crawl|spider|slurp|headless|preview|monitor|uptime|lighthouse|pagespeed|gtmetrix|pingdom|google-(inspectiontool|read-aloud|extended|safety|site-verification|structured-data|adwords)|googleother|feedfetcher|apis-google|mediapartners|storebot|adsbot|bingpreview|yeti\/|petal|yandex|baidu|sogou|bytespider|ccbot|chatgpt-user|oai-searchbot|gptbot|claude-user|claude-searchbot|anthropic|perplexity|cohere|amazonbot|applebot|duckassist|diffbot|semrush|ahrefs|mj12|dotbot|dataforseo|facebookexternalhit|meta-externalagent|whatsapp|telegram|discord|slack|skype|embedly|quora link|ia_archiver|archive\.org|scrapy|httpclient|go-http|okhttp|java\/|axios|curl|wget|python|node-fetch|undici|phantomjs|puppeteer|playwright|selenium|webdriver|electron/i;

export function looksAutomated(userAgent: string | null): boolean {
  return !userAgent || AUTOMATED.test(userAgent);
}

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

async function dailyKey(day: string): Promise<string> {
  const kv = getKv();
  const name = `hfy:tsalt:${day}`;
  const existing = await kv.get(name);
  if (existing) return existing;
  const fresh = randomBytes(32).toString("base64");
  await kv.setIfAbsent(name, fresh, 26 * 3600);
  return (await kv.get(name)) ?? fresh;
}

/** Records one page view. Never throws: counting must not break a page. */
export async function recordPageView(input: { path: string; referrerHost?: string | null; utmSource?: string | null; locale: string; ownHost: string; address: string; userAgent: string | null }, now = new Date(), q?: Queryable): Promise<{ counted: boolean; newVisitor: boolean }> {
  try {
    if (looksAutomated(input.userAgent)) return { counted: false, newVisitor: false };
    const path = normalizePath(input.path);
    if (path === "(admin)") return { counted: false, newVisitor: false };
    const source = classifySource(input);
    const locale = ["he", "en", "ar", "ru"].includes(input.locale) ? input.locale : "he";
    const day = dayOf(now);
    const hash = createHmac("sha256", await dailyKey(day)).update(`${input.address}\n${input.userAgent ?? ""}`).digest("base64url");
    const newVisitor = await getKv().setIfAbsent(`hfy:tv:${day}:${hash}`, "1", 26 * 3600);
    const db = q ?? (await getDb());
    await db.query(
      `INSERT INTO traffic_daily (day, path, source, locale, views, visitors) VALUES ($1::date,$2,$3,$4,1,$5::int)
       ON CONFLICT (day, path, source, locale) DO UPDATE SET views = traffic_daily.views + 1, visitors = traffic_daily.visitors + EXCLUDED.visitors`,
      [day, path, source, locale, newVisitor ? 1 : 0],
    );
    return { counted: true, newVisitor };
  } catch {
    return { counted: false, newVisitor: false };
  }
}

export interface TrafficReport {
  days: number;
  totals: { views: number; visitors: number };
  today: { views: number; visitors: number };
  previous: { views: number; visitors: number };
  series: { day: string; views: number; visitors: number }[];
  bySource: { source: string; views: number; visitors: number }[];
  byPage: { path: string; views: number; visitors: number }[];
  byLocale: { locale: string; views: number; visitors: number }[];
}

/** Totals for the last `days` days (today included), with the same number of days before them for comparison. */
export async function trafficReport(days = 30, now = new Date(), q?: Queryable): Promise<TrafficReport> {
  const db = q ?? (await getDb());
  const end = dayOf(now);
  const start = dayOf(new Date(now.getTime() - (days - 1) * 86_400_000));
  const prevStart = dayOf(new Date(now.getTime() - (2 * days - 1) * 86_400_000));
  const num = (v: unknown) => Number(v ?? 0);
  const where = "day >= $1::date AND day <= $2::date AND source <> 'internal'";
  const group = async <K extends string>(column: K) =>
    (await db.query<Record<string, unknown>>(`SELECT ${column} AS k, SUM(views) AS views, SUM(visitors) AS visitors FROM traffic_daily WHERE day >= $1::date AND day <= $2::date GROUP BY 1 ORDER BY 2 DESC LIMIT 50`, [start, end])).rows.map((r) => ({ k: String(r.k), views: num(r.views), visitors: num(r.visitors) }));
  const [all, prev, today, daily, sources, pages, locales] = await Promise.all([
    db.query<Record<string, unknown>>("SELECT SUM(views) AS views, SUM(visitors) AS visitors FROM traffic_daily WHERE day >= $1::date AND day <= $2::date", [start, end]),
    db.query<Record<string, unknown>>("SELECT SUM(views) AS views, SUM(visitors) AS visitors FROM traffic_daily WHERE day >= $1::date AND day < $2::date", [prevStart, start]),
    db.query<Record<string, unknown>>("SELECT SUM(views) AS views, SUM(visitors) AS visitors FROM traffic_daily WHERE day = $1::date", [end]),
    db.query<Record<string, unknown>>("SELECT day, SUM(views) AS views, SUM(visitors) AS visitors FROM traffic_daily WHERE day >= $1::date AND day <= $2::date GROUP BY 1 ORDER BY 1", [start, end]),
    db.query<Record<string, unknown>>(`SELECT source AS k, SUM(views) AS views, SUM(visitors) AS visitors FROM traffic_daily WHERE ${where} GROUP BY 1 ORDER BY 3 DESC, 2 DESC LIMIT 50`, [start, end]),
    group("path"),
    group("locale"),
  ]);
  const byDay = new Map(daily.rows.map((r) => [new Date(String(r.day)).toISOString().slice(0, 10), { views: num(r.views), visitors: num(r.visitors) }]));
  const series: TrafficReport["series"] = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = dayOf(new Date(now.getTime() - i * 86_400_000));
    series.push({ day: d, ...(byDay.get(d) ?? { views: 0, visitors: 0 }) });
  }
  const one = (r: { rows: Record<string, unknown>[] }) => ({ views: num(r.rows[0]?.views), visitors: num(r.rows[0]?.visitors) });
  return {
    days,
    totals: one(all),
    today: one(today),
    previous: one(prev),
    series,
    bySource: sources.rows.map((r) => ({ source: String(r.k), views: num(r.views), visitors: num(r.visitors) })),
    byPage: pages.map((r) => ({ path: r.k, views: r.views, visitors: r.visitors })),
    byLocale: locales.map((r) => ({ locale: r.k, views: r.views, visitors: r.visitors })),
  };
}
