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
    <section className="home-info stack" aria-labelledby="home-guides-title" data-testid="home-info">
      {guides.length > 0 ? (
        <>
          <h2 id="home-guides-title">{t("home.guides.title")}</h2>
          <ul className="home-guides" data-testid="home-guides">
            {guides.map((g) => (
              <li key={g.slug}>
                <Link href={`/resources/${g.locale}/${g.slug}`}>{g.title}</Link>
              </li>
            ))}
            <li>
              <Link href={`/resources/${locale}`}>{t("home.guides.all")}</Link>
            </li>
          </ul>
        </>
      ) : (
        <h2 id="home-guides-title" className="sr-only">
          {t("home.info.title")}
        </h2>
      )}
      <h2>{t("home.faq.title")}</h2>
      <div className="home-faq" data-testid="home-faq">
        {HOME_FAQ.map((n) => (
          <details key={n}>
            <summary>{t(`home.faq.q${n}`)}</summary>
            <p>
              {t(`home.faq.a${n}`)}
              {n === 7 ? (
                <>
                  {" "}
                  <Link href={locale === "he" ? "/why-ai" : `/why-ai?lang=${locale}`}>{t("nav.whyAi")}</Link>
                </>
              ) : null}
            </p>
          </details>
        ))}
      </div>
    </section>
  );
}
