import Link from "next/link";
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
          <Link className="brand" href="/" aria-label={`${name} – ${t("nav.home")}`}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={brand.iconPath} alt="" width={32} height={32} />
            <span>{name}</span>
          </Link>
          <div className="header-actions">
            <Link className="btn btn--urgent btn--small" href="/help" data-testid="header-help">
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
          <Link href="/help">{t("nav.help")}</Link>
          <Link href="/settings">{t("nav.settings")}</Link>
          <Link href="/privacy">{t("nav.privacy")}</Link>
          <Link href="/accessibility">{t("nav.accessibility")}</Link>
          <Link href="/about">{t("nav.about")}</Link>
          <Link href="/resources">{t("nav.resources")}</Link>
          <Link href="/transparency">{t("nav.transparency")}</Link>
        </nav>
        <p className="footer-gift" data-testid="footer-gift">
          <span className="gift__heart" aria-hidden="true">♥</span> {t("home.gift.title")}. {t("home.gift.body")}
        </p>
        <p>{t("home.notTherapy")}</p>
      </footer>
      <SwRegister />
      <PageViewBeacon />
    </I18nProvider>
  );
}
