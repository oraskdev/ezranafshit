import { metaDescription } from "@/content/seo";
import type { Metadata } from "next";
import Link from "next/link";
import { OTHER_COUNTRY, effectiveResources, getPack, listCountries } from "@/countries";
import { translate, type MessageKey } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { ResourceCard } from "@/components/ResourceCard";
import { resourceOverlay } from "@/resources/overlay";
import { toView } from "@/resources/view";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPrefs();
  return { title: { absolute: translate(locale, "help.metaTitle") }, description: metaDescription(translate(locale, "help.metaDescription")) };
}

/**
 * Urgent help. Rendered on the server from the typed directory, so it needs no JavaScript,
 * no cookies, no login, no age check and no AI. It keeps working when the database,
 * the AI providers or the budget are unavailable.
 */
export default async function HelpPage({ searchParams }: { searchParams: Promise<{ country?: string }> }) {
  const prefs = await getPrefs();
  const { locale } = prefs;
  const t = (k: MessageKey, v?: Record<string, string | number>) => translate(locale, k, v);
  const sp = await searchParams;
  const requested = (sp.country ?? prefs.country ?? "IL").toUpperCase();
  const pack = getPack(requested);
  const overlay = await resourceOverlay();
  const resources = pack ? effectiveResources(pack.code, overlay).map((r) => toView(r, locale)) : [];
  const urgent = resources.filter((r) => r.urgent);
  const human = resources.filter((r) => !r.urgent && (r.category === "emotional_support" || r.category === "trauma"));
  const more = resources.filter((r) => !r.urgent && !human.includes(r));
  const minors = resources.filter((r) => r.minorAppropriate && (r.category === "emotional_support" || r.category === "children_youth"));

  return (
    <main id="main">
      <h1>{t("help.title")}</h1>
      <p>
        <strong>{t("help.lead")}</strong>
      </p>

      {resources.length > 0 ? (
        <>
          <p className="muted">
            {pack?.code === "IL" ? t("help.countryNote") : null} <a href="#country">{t("help.countrySwitch")}</a>
          </p>
          <section aria-labelledby="h-urgent">
            <h2 id="h-urgent">{t("help.urgentHeading")}</h2>
            {urgent.map((r) => (
              <ResourceCard key={r.id} r={r} locale={locale} urgent />
            ))}
            <p className="muted">{t("help.dialNote")}</p>
            <p className="muted">{t("help.safePerson")}</p>
          </section>
          {human.length > 0 ? (
            <section aria-labelledby="h-human">
              <h2 id="h-human">{t("help.humanHeading")}</h2>
              {human.map((r) => (
                <ResourceCard key={r.id} r={r} locale={locale} />
              ))}
            </section>
          ) : null}
          {more.length > 0 ? (
            <section aria-labelledby="h-more">
              <h2 id="h-more">{t("help.moreHeading")}</h2>
              {more.map((r) => (
                <ResourceCard key={r.id} r={r} locale={locale} />
              ))}
            </section>
          ) : null}
          {minors.length > 0 ? (
            <section aria-labelledby="h-minors" id="under-18">
              <h2 id="h-minors">{t("help.minorsHeading")}</h2>
              <p className="muted">{t("gate.under18")}</p>
              <ul>
                {minors.map((r) => (
                  <li key={r.id}>
                    {r.name}
                    {r.phone ? (
                      <>
                        {": "}
                        <a href={r.telHref!} className="num" data-help-link="tel">
                          {r.phone}
                        </a>
                      </>
                    ) : null}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <div className="notice notice--warn" data-testid="no-verified">
          {t("help.noVerified")}
        </div>
      )}

      <section aria-labelledby="h-general" className="card card--soft">
        <h2 id="h-general">{t("help.general.title")}</h2>
        <p style={{ marginBlockEnd: 0 }}>{t("help.general.body")}</p>
      </section>

      <section aria-labelledby="country" className="card">
        <h2 id="country">{t("help.countryHeading")}</h2>
        <form method="get" action="/help" className="row">
          <label htmlFor="country-select" className="sr-only">
            {t("help.countryHeading")}
          </label>
          <select id="country-select" name="country" defaultValue={pack ? pack.code : OTHER_COUNTRY} style={{ flex: "1 1 12rem" }}>
            {listCountries().map((c) => (
              <option key={c.code} value={c.code}>
                {c.name[locale]}
              </option>
            ))}
            <option value={OTHER_COUNTRY}>{t("gate.countryOther")}</option>
          </select>
          <button className="btn" type="submit">
            {t("help.countryApply")}
          </button>
        </form>
      </section>

      <p className="muted">{t("help.notMonitored")}</p>
      <p className="muted">{t("help.quickExit")}</p>
      <p className="muted">{t("help.offline")}</p>
      <p>
        <Link href="/contacts">{t("panel.trustedContact")}</Link>
      </p>
    </main>
  );
}
