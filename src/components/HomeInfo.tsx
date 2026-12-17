import Link from "next/link";
import type { Article } from "@/content/articles";
import { translate, type Locale, type MessageKey } from "@/i18n";

/**
 * Plain, indexable text under the call button: what the service is, popular guides and short answers to the
 * questions people ask before they start. Server-rendered, no script.
 */
export const HOME_FAQ = [7, 1, 2, 3, 4, 5, 6] as const;

export function HomeInfo({ locale, guides }: { locale: Locale; guides: Pick<Article, "slug" | "locale" | "title" | "summary">[] }) {
  const t = (k: string) => translate(locale, k as MessageKey);
  return (
    <section className="home-info stack" aria-labelledby="home-info-title" data-testid="home-info">
      <h2 id="home-info-title">{t("home.info.title")}</h2>
      <p>{t("home.info.p1")}</p>
      <p>{t("home.info.p2")}</p>
      <p>
        <Link href={locale === "he" ? "/why-ai" : `/why-ai?lang=${locale}`}>{t("nav.whyAi")}</Link>
      </p>
      {guides.length > 0 ? (
        <>
          <h2>{t("home.guides.title")}</h2>
          <ul className="home-guides" data-testid="home-guides">
            {guides.map((g) => (
              <li key={g.slug}>
                <Link href={`/resources/${g.locale}/${g.slug}`}>{g.title}</Link>
              </li>
            ))}
          </ul>
          <p>
            <Link href={`/resources/${locale}`}>{t("home.guides.all")}</Link>
          </p>
        </>
      ) : null}
      <h2>{t("home.faq.title")}</h2>
      <div className="stack" data-testid="home-faq">
        {HOME_FAQ.map((n) => (
          <details key={n} className="card">
            <summary>
              <strong>{t(`home.faq.q${n}`)}</strong>
            </summary>
            <p>{t(`home.faq.a${n}`)}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
