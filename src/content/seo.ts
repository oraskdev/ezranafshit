import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getEnv } from "@/config/env";
import { LOCALES, LOCALE_META, type Locale } from "@/i18n";
import type { Article } from "./articles";

/**
 * Search visibility helpers. Nothing here loads a third-party script: measurement comes from the search
 * engines' own consoles, never from analytics code on the pages.
 */
export function indexingAllowed(): boolean {
  const env = getEnv();
  return env.ALLOW_INDEXING && (env.APP_ENV === "production" || (env.APP_ENV === "staging" && env.PUBLIC_PILOT));
}

/** A staging deployment opened to everyone. */
export function publicPilot(): boolean {
  const env = getEnv();
  return env.APP_ENV === "staging" && env.PUBLIC_PILOT;
}

/** Public pages that exist in every language and are reached by `?lang=` (Hebrew is the default, without the parameter). */
export const LOCALIZED_PAGES = ["/", "/help", "/why-ai", "/about", "/privacy", "/accessibility", "/transparency", "/resources"] as const;
export const localizedPath = (path: string, locale: string) => (locale === "he" ? path : `${path}?lang=${locale}`);

/** Long-form pages and the languages they are actually written in. Other languages show the English text. */
export const TRANSLATED_PAGES: Record<string, readonly Locale[]> = {
  "/about": ["he", "en"],
  "/privacy": ["he", "en"],
  "/accessibility": ["he", "en"],
};

/** Languages in which a localized page really exists (no fallback text), for hreflang and the sitemap. */
export function pageLocales(path: string, available: readonly Locale[]): Locale[] {
  const written = TRANSLATED_PAGES[path];
  return written ? available.filter((l) => written.includes(l)) : [...available];
}

/** Search-result description: at most `max` characters, cut at a word boundary. */
export function metaDescription(text: string, max = 158): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${(at > max * 0.6 ? cut.slice(0, at) : cut).replace(/[,;:.\-–]+$/, "")}…`;
}

/** Page title for search results: the site name is added only when the whole fits in about 60 characters. */
export function seoTitle(title: string, siteName: string, max = 60): string | { absolute: string } {
  return title.length + siteName.length + 3 > max ? { absolute: title } : title;
}

export const articlePath = (locale: string, slug: string) => `/resources/${locale}/${slug}`;
export const hubPath = (locale: string) => `/resources/${locale}`;

/** hreflang map for a set of same-content pages in different languages. Hebrew is the default version. */
export function languageAlternates(entries: { locale: string; path: string }[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of entries) if ((LOCALES as readonly string[]).includes(e.locale)) out[LOCALE_META[e.locale as Locale].bcp47] = e.path;
  const fallback = entries.find((e) => e.locale === "he") ?? entries[0];
  if (fallback) out["x-default"] = fallback.path;
  return out;
}

/** Languages that have at least one article the public may read in this environment. */
export function hubLocales(visible: Pick<Article, "locale">[]): Locale[] {
  return LOCALES.filter((l) => visible.some((a) => a.locale === l));
}

export interface SeoResearch {
  checkedOn: string;
  method: string;
  competitors: { name: string; url: string; languages: string[]; kind: string; strength: string; seenFor: string[] }[];
  keywords: Record<string, { slug: string; phrases: string[] }[]>;
}

/** Desk research on who is visible for the site's topics (config/seo.json). Null until it has been gathered. */
export function seoResearch(): SeoResearch | null {
  const file = path.join(process.cwd(), "config", "seo.json");
  if (!existsSync(file)) return null;
  try {
    const d = JSON.parse(readFileSync(file, "utf8")) as SeoResearch;
    return Array.isArray(d.competitors) && d.keywords && typeof d.keywords === "object" ? d : null;
  } catch {
    return null;
  }
}
