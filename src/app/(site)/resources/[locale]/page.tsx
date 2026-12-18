import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { visibleArticles } from "@/content/articles";
import { hubLocales, hubPath, indexingAllowed, languageAlternates, metaDescription } from "@/content/seo";
import { LOCALE_META, isLocale, translate } from "@/i18n";

export const dynamic = "force-dynamic";
type Params = Promise<{ locale: string }>;

/** One address per language for the resource centre, so each language has its own page for readers and search engines. */
export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const { locale } = await params;
  if (!isLocale(locale)) return { title: "404", robots: { index: false, follow: false } };
  const all = await visibleArticles();
  const mine = all.filter((a) => a.locale === locale);
  const readable = mine.length > 0;
  return {
    title: translate(locale, "resources.metaTitle"),
    description: metaDescription(translate(locale, "resources.metaDescription")),
    alternates: { canonical: hubPath(locale), languages: languageAlternates(hubLocales(all).map((l) => ({ locale: l, path: hubPath(l) }))) },
    openGraph: { type: "website", title: translate(locale, "resources.metaTitle"), description: translate(locale, "resources.metaDescription"), images: [{ url: `/brand/og-${locale}.png`, width: 1200, height: 630 }], locale: LOCALE_META[locale].bcp47, url: hubPath(locale) },
    robots: readable && indexingAllowed() ? { index: true, follow: true } : { index: false, follow: false },
  };
}

export default async function ResourceHubPage({ params }: { params: Params }) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  const all = await visibleArticles();
  const mine = all.filter((a) => a.locale === locale).sort((a, b) => a.title.localeCompare(b.title, LOCALE_META[locale].bcp47));
  if (mine.length === 0) notFound();
  const others = hubLocales(all).filter((l) => l !== locale);
  return (
    <main id="main" lang={LOCALE_META[locale].bcp47} dir={LOCALE_META[locale].dir}>
      <h1>{translate(locale, "resources.title")}</h1>
      <p>{translate(locale, "resources.lead")}</p>
      {others.length > 0 ? (
        <nav aria-label={translate(locale, "resources.otherLanguages")} className="row" data-testid="hub-languages">
          {others.map((l) => (
            <Link key={l} className="btn btn--small" href={hubPath(l)} hrefLang={LOCALE_META[l].bcp47} lang={LOCALE_META[l].bcp47}>
              {LOCALE_META[l].nativeName}
            </Link>
          ))}
        </nav>
      ) : null}
      <ul className="stack" style={{ listStyle: "none", padding: 0 }} data-testid="hub-list">
        {mine.map((a) => (
          <li key={a.slug} className="card">
            <h2 style={{ marginTop: 0 }}>
              <Link href={`/resources/${a.locale}/${a.slug}`}>{a.title}</Link>
            </h2>
            <p>{a.summary}</p>
            <p className="muted">
              {translate(locale, "resources.readingTime", { minutes: a.readingMinutes })}
              {a.status !== "published" ? ` · ${translate(locale, "resources.draftNotice")}` : ""}
            </p>
          </li>
        ))}
      </ul>
      <p>
        <Link className="btn btn--urgent" href="/help">
          {translate(locale, "nav.help")}
        </Link>
      </p>
    </main>
  );
}
