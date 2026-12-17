import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { brand } from "@/config/brand";
import { getEnv } from "@/config/env";
import { LOCALE_META, catalogFor, translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { I18nProvider } from "@/components/I18nProvider";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPrefs();
  const env = getEnv();
  const indexable = env.ALLOW_INDEXING && env.APP_ENV === "production";
  return {
    metadataBase: new URL(env.APP_BASE_URL),
    title: { default: translate(locale, "meta.title"), template: `%s · ${locale === "he" ? brand.nameHe : brand.nameEn}` },
    description: translate(locale, "meta.description"),
    applicationName: brand.shortName,
    manifest: "/manifest.webmanifest",
    icons: { icon: brand.iconPath, apple: "/brand/icon-180.png" },
    robots: indexable ? { index: true, follow: true } : { index: false, follow: false, nocache: true },
    openGraph: { type: "website", siteName: locale === "he" ? brand.nameHe : brand.nameEn, title: translate(locale, "meta.title"), description: translate(locale, "meta.description"), locale: LOCALE_META[locale].bcp47 },
    formatDetection: { telephone: false },
    referrer: "no-referrer",
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf7f2" },
    { media: "(prefers-color-scheme: dark)", color: "#141d24" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const prefs = await getPrefs();
  const { locale } = prefs;
  const meta = LOCALE_META[locale];
  const name = locale === "he" ? brand.nameHe : brand.nameEn;
  return (
    <html lang={meta.bcp47} dir={meta.dir} data-theme={prefs.theme === "auto" ? undefined : prefs.theme} data-text={prefs.text} data-motion={prefs.motion === "reduce" ? "reduce" : undefined}>
      <body>
        <I18nProvider value={{ locale, dir: meta.dir, catalog: catalogFor(locale), brandName: name }}>
          {children}
        </I18nProvider>
      </body>
    </html>
  );
}
