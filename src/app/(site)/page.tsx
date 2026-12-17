import { brand, brandName } from "@/config/brand";
import { getEnv } from "@/config/env";
import { translate } from "@/i18n";
import { ConversationPage } from "@/lib/conversation-page";
import { getNonce, getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

/** Home: one large button starts a call. Writing and urgent help sit directly below it. */
export default async function HomePage() {
  const { locale } = await getPrefs();
  const base = getEnv().APP_BASE_URL;
  // Machine-readable description of the service for search engines and AI assistants.
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      name: brandName(locale),
      alternateName: [brand.nameHe, brand.nameEn, brand.nameAr, brand.nameRu],
      url: base,
      description: translate(locale, "meta.description"),
      inLanguage: ["he", "en", "ar", "ru"],
      isAccessibleForFree: true,
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      name: brand.nameHe,
      alternateName: brand.nameEn,
      url: base,
      logo: `${base}${brand.iconPath}`,
      areaServed: "IL",
      description: translate("en", "meta.description"),
    },
  ];
  return (
    <>
      <ConversationPage mode="voice" hero />
      <script type="application/ld+json" nonce={await getNonce()} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
