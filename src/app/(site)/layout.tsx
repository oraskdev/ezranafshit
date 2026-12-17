import Link from "next/link";
import { headers } from "next/headers";
import { LOCALIZED_PAGES, hubPath, localizedPath } from "@/content/seo";
import type { ReactNode } from "react";
import { brand, brandName } from "@/config/brand";
import { getEnv, isSimulated } from "@/config/env";
import { LOCALE_META, catalogFor, translate } from "@/i18n";
import { I18nProvider } from "@/components/I18nProvider";
import { getPrefs } from "@/lib/prefs";
import { QuickExit } from "@/components/QuickExit";
import { SwRegister } from "@/components/SwRegister";
import { PageViewBeacon } from "@/components/PageViewBeacon";

/** Site chrome: header with always-visible help and quick exit, environment banners, footer. */
export default async function SiteLayout({ children }: { children: ReactNode }) {
  const { locale } = await getPrefs();
  const env = getEnv();
  // When the page language comes from its address (?lang= or an article path), links keep that language, so a
  // search engine that follows them stays in the same language. A saved choice (cookie) needs no parameter.
  const addressLang = (await headers()).get("x-lang");
  const lp = (path: string) => (!addressLang || !(LOCALIZED_PAGES as readonly string[]).includes(path) ? path : path === "/resources" ? hubPath(addressLang) : localizedPath(path, addressLang));
  const t = (k: Parameters<typeof translate>[1]) => translate(locale, k);
  const simulated = isSimulated(env).parts.includes("llm");
  const name = brandName(locale);
  return (
    <I18nProvider value={{ locale, dir: LOCALE_META[locale].dir, catalog: catalogFor(locale), brandName: name }}>
      <a className="skip" href="#main">
        {t("nav.skip")}
      </a>
      <header className="site-header">
        <div className="site-header__inner">
          <Link className="brand" href={lp("/")} aria-label={`${name} – ${t("nav.home")}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brand.symbolPath} alt="" width={42} height={40} data-testid="brand-symbol" />
            <span className="brand__text">
              <span className="brand__name">{name}</span>
              <span className="brand__domain" lang="en" dir="ltr">
                {brand.displayDomain}
              </span>
            </span>
          </Link>
          <div className="header-actions">
            <Link className="btn btn--urgent btn--small" href={lp("/help")} data-testid="header-help">
              {t("nav.help")}
            </Link>
            <QuickExit />
          </div>
        </div>
      </header>
      {env.APP_ENV === "staging" ? <div className="banner" role="note" data-testid="env-banner">{env.PUBLIC_PILOT ? t("banner.pilot") : t("banner.staging")}</div> : null}
      {simulated ? <div className="banner" role="note" data-testid="simulated-banner">{t("banner.simulated")}</div> : null}
      {children}
      <footer className="site-footer">
        <nav aria-label={t("nav.footer")}>
          <Link href={lp("/help")}>{t("nav.help")}</Link>
          <Link href={lp("/settings")}>{t("nav.settings")}</Link>
          <Link href={lp("/privacy")}>{t("nav.privacy")}</Link>
          <Link href={lp("/accessibility")}>{t("nav.accessibility")}</Link>
          <Link href={lp("/why-ai")}>{t("nav.whyAi")}</Link>
          <Link href={lp("/about")}>{t("nav.about")}</Link>
          <Link href={lp("/resources")}>{t("nav.resources")}</Link>
          <Link href={lp("/transparency")}>{t("nav.transparency")}</Link>
        </nav>
        <p>{t("home.notTherapy")}</p>
      </footer>
      <SwRegister />
      <PageViewBeacon />
    </I18nProvider>
  );
}
