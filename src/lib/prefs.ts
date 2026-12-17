import { cookies, headers } from "next/headers";
import { getEnv } from "@/config/env";
import { DEFAULT_LOCALE, availableLocales, isLocale, type Locale } from "@/i18n";

/** Non-sensitive display preferences kept in plain cookies (language, theme, text size, country). */
export interface Prefs {
  locale: Locale;
  theme: "auto" | "light" | "dark" | "contrast";
  text: "normal" | "large" | "xlarge";
  motion: "auto" | "reduce";
  country: string;
}

export async function getPrefs(): Promise<Prefs> {
  const c = await cookies();
  const locale = c.get("hfy_locale")?.value;
  const theme = c.get("hfy_theme")?.value;
  const text = c.get("hfy_text")?.value;
  const motion = c.get("hfy_motion")?.value;
  const country = c.get("hfy_country")?.value;
  return {
    locale: isLocale(locale) && availableLocales(getEnv().APP_ENV).includes(locale) ? locale : DEFAULT_LOCALE,
    theme: theme === "light" || theme === "dark" || theme === "contrast" ? theme : "auto",
    text: text === "large" || text === "xlarge" ? text : "normal",
    motion: motion === "reduce" ? "reduce" : "auto",
    country: country && /^[A-Z]{2}$/.test(country) ? country : "IL",
  };
}

export async function getNonce(): Promise<string | undefined> {
  return (await headers()).get("x-nonce") ?? undefined;
}
