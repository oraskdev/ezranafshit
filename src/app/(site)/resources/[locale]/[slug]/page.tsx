import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { brandName } from "@/config/brand";
import { getEnv } from "@/config/env";
import { allArticles, isPublic, parseBody } from "@/content/articles";
import { LOCALE_META, formatDate, isLocale, translate, type MessageKey } from "@/i18n";
import { articlePath, hubPath, indexingAllowed, languageAlternates, metaDescription, seoTitle } from "@/content/seo";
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
  const languages = languageAlternates(siblings.map((s) => ({ locale: s.locale, path: articlePath(s.locale, s.slug) })));
  return {
    title: seoTitle(article.title, brandName(article.locale)),
    description: metaDescription(article.summary),
    alternates: { canonical: `/resources/${article.locale}/${article.slug}`, languages },
    openGraph: { type: "article", title: article.title, description: metaDescription(article.summary), publishedTime: article.revisedAt, images: [{ url: `/brand/og-${article.locale}.png`, width: 1200, height: 630 }], locale: LOCALE_META[article.locale as keyof typeof LOCALE_META].bcp47, modifiedTime: article.revisedAt, url: `/resources/${article.locale}/${article.slug}` },
    // Unpublished texts are never indexable, in any environment.
    // Indexable when the public may read it here (published in production; any non-withdrawn text in a public pilot).
    robots: isPublic(article) && indexingAllowed() ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function ArticlePage({ params }: { params: Params }) {
  const found = await find(params);
  if (!found) notFound();
  const { article, all, siblings } = found;
  const translations = siblings.filter((s) => s.locale !== article.locale);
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
    datePublished: article.revisedAt,
    image: `${base}/brand/og-${article.locale}.png`,
    author: { "@type": "Organization", name: brandName(article.locale), url: base },
    isAccessibleForFree: true,
    mainEntityOfPage: `${base}/resources/${article.locale}/${article.slug}`,
    publisher: { "@type": "Organization", name: brandName(locale), url: base },
    citation: article.sources.map((s) => s.url),
  };
  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: t("nav.resources"), item: `${base}${hubPath(article.locale)}` },
      { "@type": "ListItem", position: 2, name: article.title, item: `${base}${articlePath(article.locale, article.slug)}` },
    ],
  };
  return (
    <main id="main" lang={LOCALE_META[locale].bcp47} dir={LOCALE_META[locale].dir}>
      <p>
        <Link href={hubPath(article.locale)}>{t("nav.resources")}</Link>
      </p>
      <article>
        <h1>{article.title}</h1>
        <p className="muted">
          {t("resources.revised", { date: formatDate(article.revisedAt, locale) })} · {t("resources.readingTime", { minutes: article.readingMinutes })}
        </p>
        {article.status === "published" && !article.reviewer ? (
          <p className="muted" data-testid="ai-note">
            {t("resources.aiNote")}
          </p>
        ) : null}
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
        {translations.length > 0 ? (
          <nav aria-labelledby="lang-h" data-testid="article-languages">
            <h2 id="lang-h">{t("resources.thisInOtherLanguages")}</h2>
            <p className="row">
              {translations.map((s) => (
                <Link key={s.locale} className="btn btn--small" href={articlePath(s.locale, s.slug)} hrefLang={LOCALE_META[s.locale as keyof typeof LOCALE_META].bcp47} lang={LOCALE_META[s.locale as keyof typeof LOCALE_META].bcp47}>
                  {LOCALE_META[s.locale as keyof typeof LOCALE_META].nativeName}
                </Link>
              ))}
            </p>
          </nav>
        ) : null}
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
      {isPublic(article) && indexingAllowed() ? <script type="application/ld+json" nonce={await getNonce()} dangerouslySetInnerHTML={{ __html: JSON.stringify([jsonLd, breadcrumbLd]).replace(/</g, "\\u003c") }} /> : null}
    </main>
  );
}
