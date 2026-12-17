import { getEnv } from "@/config/env";
import { IL_PACK } from "./packs/il";
import type { CountryPack, CountryStatus, ResourceEntry } from "./types";

const planned = (code: string, name: CountryPack["name"], defaultLocale: string, supportedLocales: string[], currency: string, timezone: string, minAge = 18): CountryPack => ({
  code,
  version: 1,
  status: "planned",
  name,
  defaultLocale,
  supportedLocales,
  currency,
  timezone,
  minAge,
  dataResidency: "Not assessed.",
  legalStatus: "Not assessed. No local counsel engaged.",
  culturalGuidance: [],
  consent: { aiDisclosureVersion: 1, memoryConsentVersion: 1, contactsConsentVersion: 1 },
  localPartners: [],
  approval: { approvedBy: null, approvedAt: null, evidenceUrl: null },
  // Deliberately empty: no number is listed for a country until it is verified from authoritative local sources.
  resources: [],
});

export const COUNTRY_PACKS: Record<string, CountryPack> = {
  IL: IL_PACK,
  US: planned("US", { he: "ארצות הברית", en: "United States", ar: "الولايات المتحدة", ru: "США" }, "en", ["en", "es"], "USD", "America/New_York"),
  GB: planned("GB", { he: "בריטניה", en: "United Kingdom", ar: "المملكة المتحدة", ru: "Великобритания" }, "en", ["en"], "GBP", "Europe/London"),
  FR: planned("FR", { he: "צרפת", en: "France", ar: "فرنسا", ru: "Франция" }, "fr", ["fr"], "EUR", "Europe/Paris"),
  DE: planned("DE", { he: "גרמניה", en: "Germany", ar: "ألمانيا", ru: "Германия" }, "de", ["de"], "EUR", "Europe/Berlin"),
  ES: planned("ES", { he: "ספרד", en: "Spain", ar: "إسبانيا", ru: "Испания" }, "es", ["es"], "EUR", "Europe/Madrid"),
  CA: planned("CA", { he: "קנדה", en: "Canada", ar: "كندا", ru: "Канада" }, "en", ["en", "fr"], "CAD", "America/Toronto"),
  AU: planned("AU", { he: "אוסטרליה", en: "Australia", ar: "أستراليا", ru: "Австралия" }, "en", ["en"], "AUD", "Australia/Sydney"),
};

export const OTHER_COUNTRY = "ZZ";

export function getPack(code: string | null | undefined): CountryPack | null {
  if (!code) return null;
  return COUNTRY_PACKS[code.toUpperCase()] ?? null;
}

export function listCountries(): CountryPack[] {
  return Object.values(COUNTRY_PACKS);
}

export function isStale(entry: ResourceEntry, today = new Date()): boolean {
  return entry.expiresOn < today.toISOString().slice(0, 10);
}

export interface ResourceOverlay {
  status?: Record<string, ResourceEntry["status"]>;
  reviewer?: Record<string, string>;
  /** Dates recorded by the reviewer; they replace the pack's dates for that entry. */
  verifiedOn?: Record<string, string>;
  expiresOn?: Record<string, string>;
  countryStatus?: Record<string, CountryStatus>;
}

/** Which resource statuses may be shown to the public in the current environment. */
export function displayableStatuses(appEnv = getEnv().APP_ENV): ResourceEntry["status"][] {
  return appEnv === "production" ? ["approved"] : ["approved", "pending_review"];
}

export function effectiveResources(code: string, overlay: ResourceOverlay = {}, today = new Date(), appEnv = getEnv().APP_ENV): ResourceEntry[] {
  const pack = getPack(code);
  if (!pack) return [];
  const allowed = displayableStatuses(appEnv);
  return pack.resources
    .map((r) => ({ ...r, status: overlay.status?.[r.id] ?? r.status, reviewer: overlay.reviewer?.[r.id] ?? r.reviewer, verifiedOn: overlay.verifiedOn?.[r.id] ?? r.verifiedOn, expiresOn: overlay.expiresOn?.[r.id] ?? r.expiresOn }))
    .filter((r) => allowed.includes(r.status) && !isStale(r, today));
}

/**
 * Whether AI sessions may start for a country. Fails closed:
 * production requires an approved pack with at least one approved, fresh ambulance,
 * police and human-support entry. Outside production a review candidate is enough,
 * so reviewers can exercise the pilot flow.
 */
export function countryActivation(code: string, overlay: ResourceOverlay = {}, today = new Date(), appEnv = getEnv().APP_ENV): { active: boolean; reason: string | null } {
  const pack = getPack(code);
  if (!pack) return { active: false, reason: "unknown_country" };
  const status = overlay.countryStatus?.[pack.code] ?? pack.status;
  if (status === "planned" || status === "suspended") return { active: false, reason: `country_${status}` };
  if (appEnv === "production" && status !== "approved") return { active: false, reason: "country_not_approved" };
  const res = effectiveResources(code, overlay, today, appEnv);
  const has = (c: ResourceEntry["category"]) => res.some((r) => r.category === c);
  if (!has("ambulance") || !has("police") || !has("emotional_support")) return { active: false, reason: "verified_resources_missing_or_stale" };
  return { active: true, reason: null };
}

export function allowedPhonesFor(code: string, overlay: ResourceOverlay = {}): string[] {
  const out: string[] = [];
  for (const r of effectiveResources(code, overlay)) {
    if (r.phone) out.push(r.phone);
    for (const c of r.channels) if (c.value) out.push(c.value);
  }
  return out;
}
