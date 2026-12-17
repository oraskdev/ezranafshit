import { cookies, headers } from "next/headers";
import { getEnv } from "@/config/env";
import { looksAutomated } from "@/lib/bots";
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
 * First visit, no saved choice and no language in the address.
 * The service is Israel first: a visitor in Israel (or whose country is unknown) gets Hebrew, unless the browser
 * asks for Arabic or Russian before Hebrew, in which case that language is used. An English browser in Israel
 * gets Hebrew. Outside Israel the browser's first offered language is used. The country comes from the hosting
 * edge for this one choice only; it is not stored and does not decide which help resources are shown.
 */
export function fromBrowser(acceptLanguage: string | null, available: readonly Locale[], country: string | null = null): Locale {
  const wanted = (acceptLanguage ?? "")
    .split(",")
    .map((part) => {
      const [tag, q] = part.trim().split(";q=");
      return { lang: (tag ?? "").toLowerCase().split("-")[0] ?? "", q: q === undefined ? 1 : Number(q) || 0 };
    })
    .filter((x) => x.lang && x.q > 0)
    .sort((a, b) => b.q - a.q)
    .map((w) => (w.lang === "iw" ? "he" : w.lang)) // legacy code for Hebrew
    .filter((l) => (available as readonly string[]).includes(l)) as Locale[];
  const abroad = country !== null && /^[A-Z]{2}$/.test(country) && country !== "IL" && country !== "XX" && country !== "T1";
  if (abroad) return wanted[0] ?? DEFAULT_LOCALE;
  const first = wanted.find((l) => l !== "en");
  return first ?? DEFAULT_LOCALE;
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
    locale: isLocale(forced) && available.includes(forced) ? forced : isLocale(locale) && available.includes(locale) ? locale : (looksAutomated(h.get("user-agent")) ? DEFAULT_LOCALE : fromBrowser(accept, available, h.get("cf-ipcountry") ?? h.get("x-vercel-ip-country"))),
    theme: theme === "light" || theme === "dark" || theme === "contrast" ? theme : "auto",
    text: text === "large" || text === "xlarge" ? text : "normal",
    motion: motion === "reduce" ? "reduce" : "auto",
    country: country && /^[A-Z]{2}$/.test(country) ? country : "IL",
  };
}

export async function getNonce(): Promise<string | undefined> {
  return (await headers()).get("x-nonce") ?? undefined;
}
