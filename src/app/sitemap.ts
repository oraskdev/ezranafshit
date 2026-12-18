import type { MetadataRoute } from "next";
import { getEnv } from "@/config/env";
import { allArticles, isPublic } from "@/content/articles";
import { LOCALIZED_PAGES, articlePath, hubLocales, hubPath, indexingAllowed, languageAlternates, localizedPath, pageLocales } from "@/content/seo";
import { availableLocales } from "@/i18n";

export const dynamic = "force-dynamic";

/** Approved public pages only. Private routes and unpublished articles never appear. Empty outside an indexable production. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const env = getEnv();
  if (!indexingAllowed()) return [];
  const base = env.APP_BASE_URL;
  const locales = availableLocales(env.APP_ENV);
  // The home page is written without a trailing slash, as in the pages' own canonical links.
  const url = (path: string) => `${base}${path === "/" ? "" : path.startsWith("/?") ? path.slice(1) : path}`;
  const abs = (alts: Record<string, string>) => Object.fromEntries(Object.entries(alts).map(([k, v]) => [k, url(v)]));
  // Every public page in every language, each listing its translations.
  const pages = LOCALIZED_PAGES.filter((p) => p !== "/resources").flatMap((p) => {
    const written = pageLocales(p, locales);
    return written.map((l) => ({ url: url(localizedPath(p, l)), changeFrequency: "weekly" as const, alternates: { languages: abs(languageAlternates(written.map((x) => ({ locale: x, path: localizedPath(p, x) })))) } }));
  });
  // Articles the public may read here: published ones in production, every non-withdrawn one in a public pilot.
  const readable = (await allArticles()).filter((a) => isPublic(a));
  const hubLangs = hubLocales(readable);
  const hubs = hubLangs.map((l) => ({ url: `${base}${hubPath(l)}`, changeFrequency: "weekly" as const, alternates: { languages: abs(languageAlternates(hubLangs.map((x) => ({ locale: x, path: hubPath(x) })))) } }));
  const articles = readable.map((a) => ({
    url: `${base}${articlePath(a.locale, a.slug)}`,
    lastModified: a.revisedAt,
    changeFrequency: "monthly" as const,
    alternates: { languages: abs(languageAlternates(readable.filter((s) => s.slug === a.slug).map((s) => ({ locale: s.locale, path: articlePath(s.locale, s.slug) })))) },
  }));
  return [...pages, ...hubs, ...articles];
}
