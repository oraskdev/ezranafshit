import type { MetadataRoute } from "next";
import { getEnv } from "@/config/env";
import { allArticles } from "@/content/articles";
import { articlePath, hubLocales, hubPath, languageAlternates } from "@/content/seo";

export const dynamic = "force-dynamic";

/** Approved public pages only. Private routes and unpublished articles never appear. Empty outside an indexable production. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const env = getEnv();
  if (!(env.ALLOW_INDEXING && env.APP_ENV === "production")) return [];
  const base = env.APP_BASE_URL;
  const pages = ["", "/help", "/about", "/privacy", "/accessibility", "/transparency"].map((p) => ({ url: `${base}${p}`, changeFrequency: "weekly" as const }));
  const published = (await allArticles()).filter((a) => a.status === "published");
  const abs = (alts: Record<string, string>) => Object.fromEntries(Object.entries(alts).map(([k, v]) => [k, `${base}${v}`]));
  // One hub per language that has published articles, each pointing at its translations.
  const locales = hubLocales(published);
  const hubs = locales.map((l) => ({ url: `${base}${hubPath(l)}`, changeFrequency: "weekly" as const, alternates: { languages: abs(languageAlternates(locales.map((x) => ({ locale: x, path: hubPath(x) })))) } }));
  const articles = published.map((a) => ({
    url: `${base}${articlePath(a.locale, a.slug)}`,
    lastModified: a.revisedAt,
    alternates: { languages: abs(languageAlternates(published.filter((s) => s.slug === a.slug).map((s) => ({ locale: s.locale, path: articlePath(s.locale, s.slug) })))) },
  }));
  return [...pages, ...hubs, ...articles];
}
