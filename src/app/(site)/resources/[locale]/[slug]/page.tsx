import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { brand } from "@/config/brand";
import { getEnv } from "@/config/env";
import { allArticles, isPublic, parseBody } from "@/content/articles";
import { LOCALE_META, formatDate, isLocale, translate, type MessageKey } from "@/i18n";
import { getNonce } from "@/lib/prefs";
import { ArticleBody } from "@/components/ArticleBody";

export const dynamic = "force-dynamic";
type Params = Promise<{ locale: string; slug: string }>;

async function find(params: Params) {
  const { locale, slug } = await params;
  if (!isLocale(locale) || !/^[a-z0-9-]{1,60}$/.test(slug)) return null;
  const all = await allArticles();
  const article = all.find((a) => a.locale === locale && a.slug === slug);
  if (!article || !isPublic(article)) return null;
  return { article, siblings: all.filter((a) => a.slug === slug && isPublic(a)), all };
}

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const found = await find(params);
  if (!found) return { title: "404", robots: { index: false, follow: false } };
  const { article, siblings } = found;
  const published = article.status === "published";
  const languages: Record<string, string> = Object.fromEntries(siblings.map((s) => [LOCALE_META[s.locale as keyof typeof LOCALE_META].bcp47, `/resources/${s.locale}/${s.slug}`]));
  const he = siblings.find((s) => s.locale === "he");
  if (he) languages["x-default"] = `/resources/he/${he.slug}`;
  return {
    title: article.title,
    description: article.summary,
    alternates: { canonical: `/resources/${article.locale}/${article.slug}`, languages },
    openGraph: { type: "article", title: article.title, description: article.summary, locale: LOCALE_META[article.locale as keyof typeof LOCALE_META].bcp47, modifiedTime: article.revisedAt, url: `/resources/${article.locale}/${article.slug}` },
    // Unpublished texts are never indexable, in any environment.
    robots: published && getEnv().ALLOW_INDEXING && getEnv().APP_ENV === "production" ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function ArticlePage({ params }: { params: Params }) {
  const found = await find(params);
  if (!found) notFound();
  const { article, all } = found;
  const locale = article.locale as keyof typeof LOCALE_META;
  const t = (k: MessageKey, v?: Record<string, string | number>) => translate(locale, k, v);
  const related = article.related.map((slug) => all.find((a) => a.slug === slug && a.locale === article.locale && isPublic(a))).filter((a) => a !== undefined);
  const base = getEnv().APP_BASE_URL;
  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: article.title,
    description: article.summary,
    inLanguage: LOCALE_META[locale].bcp47,
    dateModified: article.revisedAt,
    mainEntityOfPage: `${base}/resources/${article.locale}/${article.slug}`,
    publisher: { "@type": "Organization", name: locale === "he" ? brand.nameHe : brand.nameEn, url: base },
    citation: article.sources.map((s) => s.url),
  };
  return (
    <main id="main" lang={LOCALE_META[locale].bcp47} dir={LOCALE_META[locale].dir}>
      <p>
        <Link href="/resources">{t("nav.resources")}</Link>
      </p>
      <article>
        <h1>{article.title}</h1>
        <p className="muted">
          {t("resources.revised", { date: formatDate(article.revisedAt, locale) })} · {t("resources.readingTime", { minutes: article.readingMinutes })}
        </p>
        {article.status !== "published" ? (
          <div className="notice notice--warn" data-testid="draft-notice">
            {t("resources.draftNotice")}
          </div>
        ) : null}
        <ArticleBody blocks={parseBody(article.body)} />
        <section aria-labelledby="src-h">
          <h2 id="src-h">{t("resources.sources")}</h2>
          <ul>
            {article.sources.map((s) => (
              <li key={s.url}>
                <a href={s.url} rel="noopener noreferrer external" lang="en" dir="ltr">
                  {s.title}
                </a>{" "}
                · {s.publisher}
              </li>
            ))}
          </ul>
        </section>
        {related.length > 0 ? (
          <nav aria-labelledby="rel-h">
            <h2 id="rel-h">{t("resources.related")}</h2>
            <ul>
              {related.map((r) => (
                <li key={r.slug}>
                  <Link href={`/resources/${r.locale}/${r.slug}`}>{r.title}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </article>
      {article.status === "published" ? <script type="application/ld+json" nonce={await getNonce()} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} /> : null}
    </main>
  );
}
