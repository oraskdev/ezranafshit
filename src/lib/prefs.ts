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

/**
 * First visit, no saved choice: the first language of the browser that the site offers.
 * A language the browser does not ask for is never guessed; the default is Hebrew.
 */
export function fromBrowser(acceptLanguage: string | null, available: readonly Locale[]): Locale {
  if (!acceptLanguage) return DEFAULT_LOCALE;
  const wanted = acceptLanguage
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { lang: (tag ?? "").toLowerCase().split("-")[0] ?? "", q: q === undefined ? 1 : Number(q) || 0 };
    })
    .filter((x) => x.lang && x.q > 0)
    .sort((a, b) => b.q - a.q);
  for (const w of wanted) {
    const lang = w.lang === "iw" ? "he" : w.lang; // legacy code for Hebrew
    if ((available as readonly string[]).includes(lang)) return lang as Locale;
  }
  return DEFAULT_LOCALE;
}

export async function getPrefs(): Promise<Prefs> {
  const c = await cookies();
  const locale = c.get("hfy_locale")?.value;
  const theme = c.get("hfy_theme")?.value;
  const text = c.get("hfy_text")?.value;
  const motion = c.get("hfy_motion")?.value;
  const country = c.get("hfy_country")?.value;
  const available = availableLocales(getEnv().APP_ENV);
  const h = await headers();
  const accept = h.get("accept-language");
  // Set by the edge for an article's own language or an explicit `?lang=`; it wins over a saved choice.
  const forced = h.get("x-lang") ?? undefined;
  return {
    locale: isLocale(forced) && available.includes(forced) ? forced : isLocale(locale) && available.includes(locale) ? locale : fromBrowser(accept, available),
    theme: theme === "light" || theme === "dark" || theme === "contrast" ? theme : "auto",
    text: text === "large" || text === "xlarge" ? text : "normal",
    motion: motion === "reduce" ? "reduce" : "auto",
    country: country && /^[A-Z]{2}$/.test(country) ? country : "IL",
  };
}

export async function getNonce(): Promise<string | undefined> {
  return (await headers()).get("x-nonce") ?? undefined;
}
