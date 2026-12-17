import type { MetadataRoute } from "next";
import { getEnv } from "@/config/env";
import { allArticles } from "@/content/articles";

export const dynamic = "force-dynamic";

/** Approved public pages only. Private routes and unpublished articles never appear. Empty outside an indexable production. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const env = getEnv();
  if (!(env.ALLOW_INDEXING && env.APP_ENV === "production")) return [];
  const base = env.APP_BASE_URL;
  const pages = ["", "/help", "/about", "/privacy", "/accessibility", "/resources", "/transparency"].map((p) => ({ url: `${base}${p}`, changeFrequency: "weekly" as const }));
  const articles = (await allArticles()).filter((a) => a.status === "published").map((a) => ({ url: `${base}/resources/${a.locale}/${a.slug}`, lastModified: a.revisedAt }));
  return [...pages, ...articles];
}
