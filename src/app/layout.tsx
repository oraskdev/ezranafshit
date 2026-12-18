import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { brand, brandName } from "@/config/brand";
import { getEnv } from "@/config/env";
import { headers } from "next/headers";
import { LOCALIZED_PAGES, indexingAllowed, localizedPath, metaDescription, pageLocales } from "@/content/seo";
import { LOCALE_META, availableLocales, translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import "./globals.css";

export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPrefs();
  const env = getEnv();
  const indexable = indexingAllowed();
  // Canonical and language versions for the pages that exist in every language. Articles and hubs set their own.
  const path = (await headers()).get("x-pathname") ?? "/";
  const localized = (LOCALIZED_PAGES as readonly string[]).includes(path);
  const written = pageLocales(path, availableLocales(env.APP_ENV));
  // A language this page is not written in shows the English text: point search engines at the English address.
  const canonicalLocale = written.includes(locale) ? locale : "en";
  const alternates = localized
    ? { canonical: localizedPath(path, canonicalLocale), languages: { ...Object.fromEntries(written.map((l) => [LOCALE_META[l].bcp47, localizedPath(path, l)])), "x-default": path } }
    : undefined;
  return {
    metadataBase: new URL(env.APP_BASE_URL),
    title: { default: translate(locale, "meta.title"), template: `%s · ${brandName(locale)}` },
    description: metaDescription(translate(locale, "meta.description")),
    applicationName: brand.shortName,
    manifest: "/manifest.webmanifest",
    icons: { icon: brand.iconPath, apple: "/brand/icon-180.png" },
    robots: indexable ? { index: true, follow: true } : { index: false, follow: false, nocache: true },
    alternates,
    openGraph: { type: "website", siteName: brandName(locale), title: translate(locale, "meta.title"), description: translate(locale, "meta.description"), locale: LOCALE_META[locale].bcp47, images: [{ url: `/brand/og-${locale}.png`, width: 1200, height: 630, alt: brandName(locale) }] },
    twitter: { card: "summary_large_image", title: translate(locale, "meta.title"), description: translate(locale, "meta.description"), images: [`/brand/og-${locale}.png`] },
    formatDetection: { telephone: false },
    referrer: "no-referrer",
  };
}

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FFFAF7" },
    { media: "(prefers-color-scheme: dark)", color: "#20141B" },
  ],
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  const prefs = await getPrefs();
  const { locale } = prefs;
  const meta = LOCALE_META[locale];
  return (
    <html lang={meta.bcp47} dir={meta.dir} data-theme={prefs.theme === "auto" ? undefined : prefs.theme} data-text={prefs.text} data-motion={prefs.motion === "reduce" ? "reduce" : undefined}>
      <body>
        {children}
      </body>
    </html>
  );
}
