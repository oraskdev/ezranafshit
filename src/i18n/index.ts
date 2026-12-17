import { brand } from "@/config/brand";
import { he, type MessageKey } from "./catalogs/he";
import { en } from "./catalogs/en";
import { ar } from "./catalogs/ar";
import { ru } from "./catalogs/ru";

export type { MessageKey };
export const LOCALES = ["he", "ar", "ru", "en"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "he";

export const LOCALE_META: Record<Locale, { dir: "rtl" | "ltr"; nativeName: string; bcp47: string; review: "source" | "author_reviewed" | "machine_draft_pending_human_review" }> = {
  he: { dir: "rtl", nativeName: "עברית", bcp47: "he-IL", review: "source" },
  ar: { dir: "rtl", nativeName: "العربية", bcp47: "ar", review: "machine_draft_pending_human_review" },
  ru: { dir: "ltr", nativeName: "Русский", bcp47: "ru", review: "machine_draft_pending_human_review" },
  en: { dir: "ltr", nativeName: "English", bcp47: "en", review: "author_reviewed" },
};

const CATALOGS: Record<Locale, Partial<Record<MessageKey, string>>> = { he, en, ar, ru };

/**
 * Locales offered to the public. In production, machine-draft translations stay hidden
 * until a native reviewer signs them off (their review status changes here).
 */
export function availableLocales(appEnv: string): Locale[] {
  return LOCALES.filter((l) => appEnv !== "production" || LOCALE_META[l].review !== "machine_draft_pending_human_review");
}

export function isLocale(v: string | undefined | null): v is Locale {
  return !!v && (LOCALES as readonly string[]).includes(v);
}

/** Missing translations fall back to English, then Hebrew, and are reported by `missingKeys`. */
export function translate(locale: Locale, key: MessageKey, vars: Record<string, string | number> = {}): string {
  const template = CATALOGS[locale][key] ?? en[key] ?? he[key] ?? key;
  const withBrand = { brand: locale === "he" ? brand.nameHe : brand.nameEn, ...vars };
  return template.replace(/\{(\w+)\}/g, (_, name: string) => String(withBrand[name as keyof typeof withBrand] ?? `{${name}}`));
}

export function catalogFor(locale: Locale): Record<MessageKey, string> {
  const out = {} as Record<MessageKey, string>;
  for (const key of Object.keys(he) as MessageKey[]) out[key] = CATALOGS[locale][key] ?? en[key] ?? he[key];
  return out;
}

export function missingKeys(locale: Locale): MessageKey[] {
  return (Object.keys(he) as MessageKey[]).filter((k) => !CATALOGS[locale][k]);
}

export function formatDate(iso: string, locale: Locale): string {
  try {
    return new Intl.DateTimeFormat(LOCALE_META[locale].bcp47, { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}
