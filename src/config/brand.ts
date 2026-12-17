/**
 * Single source of truth for brand identity. Changing the working brand,
 * domain, e-mail identity or PWA naming happens here and nowhere else.
 * Values may be overridden per environment through BRAND_* variables.
 */
export interface Brand {
  nameHe: string;
  nameEn: string;
  /** The name as written for Arabic and Russian readers. */
  nameAr: string;
  nameRu: string;
  shortName: string;
  taglineHe: string;
  taglineEn: string;
  domain: string;
  emailFromName: string;
  emailFromAddress: string;
  contactEmail: string;
  themeColor: string;
  backgroundColor: string;
  logoPath: string;
  /** Design D symbol (two embracing figures). Never mirrored, also in right-to-left layouts. */
  symbolPath: string;
  /** The domain as written for people (mixed case). */
  displayDomain: string;
  iconPath: string;
  maskableIconPath: string;
}

const env = (name: string, fallback: string): string => {
  const v = process.env[name];
  return v && v.trim() !== "" ? v.trim() : fallback;
};

export const brand: Brand = {
  nameHe: env("BRAND_NAME_HE", "עזרה נפשית"),
  nameEn: env("BRAND_NAME_EN", "Ezra Nafshit"),
  nameAr: env("BRAND_NAME_AR", "عزرا نفشيت"),
  nameRu: env("BRAND_NAME_RU", "Эзра Нафшит"),
  shortName: env("BRAND_SHORT_NAME", "עזרה נפשית"),
  taglineHe: env("BRAND_TAGLINE_HE", "מקום לדבר, בכל שעה"),
  taglineEn: env("BRAND_TAGLINE_EN", "A place to talk, at any hour"),
  domain: env("BRAND_DOMAIN", "ezranafshit.com"),
  emailFromName: env("BRAND_EMAIL_FROM_NAME", "עזרה נפשית"),
  emailFromAddress: env("BRAND_EMAIL_FROM_ADDRESS", "no-reply@ezranafshit.com"),
  contactEmail: env("BRAND_CONTACT_EMAIL", "contact@ezranafshit.com"),
  themeColor: "#AD1749",
  backgroundColor: "#FFFAF7",
  logoPath: "/brand/lockup-horizontal.svg",
  symbolPath: "/brand/hug-d.svg",
  displayDomain: env("BRAND_DISPLAY_DOMAIN", "EzraNafshit.com"),
  iconPath: "/brand/icon.svg",
  maskableIconPath: "/brand/icon-maskable.svg",
};

export function brandName(locale: string): string {
  return locale === "he" ? brand.nameHe : locale === "ar" ? brand.nameAr : locale === "ru" ? brand.nameRu : brand.nameEn;
}
