import { brand, brandName } from "@/config/brand";
import { getEnv } from "@/config/env";
import { translate } from "@/i18n";
import { ConversationPage } from "@/lib/conversation-page";
import { visibleArticles } from "@/content/articles";
import { HOME_FAQ, HomeInfo } from "@/components/HomeInfo";

/** Guides shown on the home page, in this order when they exist in the reader's language. */
const FEATURED = ["feeling-bad-right-now", "anxiety-and-worry", "loneliness", "stress", "panic-attacks", "low-mood", "sleep", "breathing-and-grounding", "helping-a-friend", "professional-help"];
import { getNonce, getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";

/** Home: one large button starts a call. Writing and urgent help sit directly below it. */
export default async function HomePage() {
  const { locale } = await getPrefs();
  const base = getEnv().APP_BASE_URL;
  const mine = await visibleArticles(locale);
  const guides = FEATURED.map((slug) => mine.find((a) => a.slug === slug)).filter((a) => a !== undefined).slice(0, 6);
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
    {
      "@context": "https://schema.org",
      "@type": "FAQPage",
      inLanguage: locale,
      mainEntity: HOME_FAQ.map((n) => ({
        "@type": "Question",
        name: translate(locale, `home.faq.q${n}` as Parameters<typeof translate>[1]),
        acceptedAnswer: { "@type": "Answer", text: translate(locale, `home.faq.a${n}` as Parameters<typeof translate>[1]) },
      })),
    },
  ];
  return (
    <>
      <ConversationPage mode="voice" hero />
      <div className="home-below">
        <HomeInfo locale={locale} guides={guides} />
      </div>
      <script type="application/ld+json" nonce={await getNonce()} dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }} />
    </>
  );
}
