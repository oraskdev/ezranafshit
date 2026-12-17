import { cookies } from "next/headers";
import type { Metadata } from "next";
import { listCountries } from "@/countries";
import { getEnv } from "@/config/env";
import { LOCALE_META, availableLocales, translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { SettingsClient } from "@/components/SettingsClient";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await getPrefs()).locale, "settings.title"), robots: { index: false, follow: false } };
}
export default async function SettingsPage() {
  const prefs = await getPrefs();
  return (
    <main id="main">
      <h1>{translate(prefs.locale, "settings.title")}</h1>
      <SettingsClient
        discreet={(await cookies()).get("hfy_discreet")?.value === "1"}
        locales={availableLocales(getEnv().APP_ENV).map((l) => ({ code: l, name: LOCALE_META[l].nativeName }))}
        theme={prefs.theme}
        text={prefs.text}
        motion={prefs.motion}
        country={prefs.country}
        countries={listCountries().map((c) => ({ code: c.code, name: c.name[prefs.locale] }))}
      />
    </main>
  );
}
