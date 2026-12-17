import type { ResourceEntry } from "@/countries/types";
import type { Locale } from "@/i18n";

/** Plain, serialisable view of a directory entry for one locale (safe to pass to client components). */
export interface ResourceView {
  id: string;
  category: ResourceEntry["category"];
  urgent: boolean;
  minorAppropriate: boolean;
  name: string;
  description: string;
  phone: string | null;
  telHref: string | null;
  channels: { type: string; label: string; value: string | null; url: string | null; hours: string | null }[];
  languages: string[];
  hours: string;
  sourceUrl: string;
  verifiedOn: string;
  expiresOn: string;
  status: ResourceEntry["status"];
}

export function telHref(phone: string): string {
  return `tel:${phone.replace(/[^\d*+#]/g, "")}`;
}

export function toView(r: ResourceEntry, locale: Locale): ResourceView {
  const pick = <T extends { he: string; en: string; ar?: string; ru?: string }>(o: T) => o[locale] ?? (locale === "he" ? o.he : o.en);
  return {
    id: r.id,
    category: r.category,
    urgent: r.urgent,
    minorAppropriate: r.minorAppropriate,
    name: pick(r.serviceName),
    description: pick(r.description),
    phone: r.phone,
    telHref: r.phone ? telHref(r.phone) : null,
    channels: r.channels.map((c) => ({ type: c.type, label: c.label[locale] ?? c.label[locale === "he" ? "he" : "en"] ?? c.label.he ?? c.type, value: c.value ?? null, url: c.url ?? null, hours: c.hours ?? null })),
    languages: r.languages,
    hours: locale === "he" ? r.hours.he : r.hours.en,
    sourceUrl: r.sourceUrl,
    verifiedOn: r.verifiedOn,
    expiresOn: r.expiresOn,
    status: r.status,
  };
}
