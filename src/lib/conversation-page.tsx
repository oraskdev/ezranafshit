import { getEnv, isSimulated } from "@/config/env";
import { getFlags } from "@/config/flags";
import { countryActivation, effectiveResources, listCountries } from "@/countries";
import { LOCALE_META, translate, type MessageKey } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { Conversation } from "@/components/Conversation";
import { resourceOverlay } from "@/resources/overlay";
import { toView } from "@/resources/view";

/** Shared server shell for /chat and /talk. Help resources are embedded so the panel never needs a fetch. */
export async function ConversationPage({ mode, hero = false }: { mode: "text" | "voice"; hero?: boolean }) {
  const prefs = await getPrefs();
  const { locale } = prefs;
  const t = (k: MessageKey) => translate(locale, k);
  const overlay = await resourceOverlay();
  let flags = { voice: true, realtime_voice: false };
  try {
    flags = await getFlags();
  } catch {
    /* environment defaults */
  }
  const countries = listCountries()
    .filter((c) => countryActivation(c.code, overlay).active)
    .map((c) => ({ code: c.code, name: c.name[locale] }));
  const defaultCountry = countries.some((c) => c.code === prefs.country) ? prefs.country : (countries[0]?.code ?? "ZZ");
  // The panel shows resources for the pilot country; the full, country-specific list is one tap away.
  const all = effectiveResources(defaultCountry === "ZZ" ? "IL" : defaultCountry, overlay).map((r) => toView(r, locale));
  const urgent = all.filter((r) => r.urgent);
  const offer = all.filter((r) => r.category === "emotional_support" && (r.urgent || r.id.includes("sahar")));
  const minor = all.filter((r) => r.minorAppropriate && (r.category === "emotional_support" || r.category === "children_youth" || r.category === "ambulance")).slice(0, 5);
  return (
    <main id="main">
      {hero ? (
        // Design D announcement: exact owner copy, once, first section under the header, above the conversation choices.
        <aside className="funding" lang={LOCALE_META[locale].bcp47} dir={LOCALE_META[locale].dir} aria-label={t("home.funding.label")} data-testid="home-funding">
          <strong>{t("home.funding.line1")}</strong>
          <span>{t("home.funding.line2")}</span>
        </aside>
      ) : null}
      <h1 style={hero ? { textAlign: "center" } : undefined}>{hero ? t("home.heading") : mode === "voice" ? t("voice.title") : t("chat.title")}</h1>
      {hero ? <p style={{ textAlign: "center" }}>{t("home.lead")}</p> : null}
      <Conversation hero={hero} initialMode={mode} countries={countries} defaultCountry={defaultCountry} urgent={urgent} offer={offer} minor={minor} simulated={isSimulated().parts.includes("llm")} voiceEnabled={flags.voice} realtimeEnabled={flags.voice && flags.realtime_voice && getEnv().APP_ENV !== "production"} />
      <noscript>
        <div className="gate__secondary">
          <a className="btn btn--urgent btn--xl" href="/help">
            {t("home.helpNow")}
          </a>
        </div>
      </noscript>
      {hero ? (
        <p className="muted" style={{ textAlign: "center", marginBlockStart: "1.2rem" }}>
          {t("home.notTherapy")} {t("home.pilot")}
        </p>
      ) : null}
    </main>
  );
}
