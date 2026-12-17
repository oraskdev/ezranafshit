export type ResourceCategory =
  | "ambulance"
  | "police"
  | "fire"
  | "emotional_support"
  | "trauma"
  | "welfare"
  | "domestic_violence"
  | "sexual_assault"
  | "elderly"
  | "soldiers_veterans"
  | "children_youth";

export type ResourceStatus = "draft" | "pending_review" | "approved" | "withdrawn";

export interface ResourceChannel {
  type: "whatsapp" | "online_chat" | "sms" | "email" | "phone_alt";
  label: Partial<Record<"he" | "en" | "ar" | "ru", string>>;
  value?: string;
  url?: string;
  hours?: string;
}

export interface ResourceEntry {
  id: string;
  version: number;
  country: string;
  region: string | null;
  category: ResourceCategory;
  /** Shown in the urgent block at the top of the help page. */
  urgent: boolean;
  /** Suitable to show to a person who disclosed being under 18. */
  minorAppropriate: boolean;
  serviceName: { he: string; en: string; ar?: string; ru?: string };
  description: { he: string; en: string; ar?: string; ru?: string };
  /** Number exactly as dialled. Null for online-only services. */
  phone: string | null;
  channels: ResourceChannel[];
  languages: string[];
  /** Hours as stated by the source. "not_stated" when the source gives none. */
  hours: { he: string; en: string };
  sourceUrl: string;
  /** Date the source was last checked. */
  verifiedOn: string;
  /** After this date the entry is stale and must be re-verified. */
  expiresOn: string;
  reviewer: string | null;
  status: ResourceStatus;
  note?: string;
}

export type CountryStatus = "planned" | "review_candidate" | "approved" | "suspended";

export interface CountryPack {
  code: string;
  version: number;
  status: CountryStatus;
  name: { he: string; en: string; ar: string; ru: string };
  defaultLocale: string;
  supportedLocales: string[];
  currency: string;
  timezone: string;
  minAge: number;
  /** Data residency expectation for stored account data. */
  dataResidency: string;
  legalStatus: string;
  culturalGuidance: string[];
  consent: { aiDisclosureVersion: number; memoryConsentVersion: number; contactsConsentVersion: number };
  localPartners: { name: string; agreement: "none" | "in_discussion" | "signed"; evidenceUrl: string | null }[];
  approval: { approvedBy: string | null; approvedAt: string | null; evidenceUrl: string | null };
  resources: ResourceEntry[];
}
