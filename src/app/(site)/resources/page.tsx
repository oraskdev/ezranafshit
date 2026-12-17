import type { Metadata } from "next";
import { visibleArticles } from "@/content/articles";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { ArticleSearch } from "@/components/ArticleSearch";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPrefs();
  return { title: translate(locale, "resources.title"), description: translate(locale, "resources.lead"), alternates: { canonical: `/resources/${locale}` } };
}

export default async function ResourcesPage() {
  const { locale } = await getPrefs();
  const all = await visibleArticles();
  const mine = all.filter((a) => a.locale === locale);
  const items = (mine.length > 0 ? mine : all.filter((a) => a.locale === "he")).map((a) => ({ slug: a.slug, locale: a.locale, title: a.title, summary: a.summary, status: a.status, readingMinutes: a.readingMinutes }));
  return (
    <main id="main">
      <h1>{translate(locale, "resources.title")}</h1>
      <p>{translate(locale, "resources.lead")}</p>
      {items.length === 0 ? <div className="notice">{translate(locale, "resources.notPublished")}</div> : <ArticleSearch items={items} />}
    </main>
  );
}
