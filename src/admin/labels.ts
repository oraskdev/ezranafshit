/** Hebrew labels for dashboard metrics, with a note on what each number does and does not mean. */
export const METRIC_HE: Record<string, { label: string; note?: string }> = {
  session_started: { label: "שיחות שהתחילו", note: "שיחות, לא אנשים" },
  session_ended: { label: "שיחות שהסתיימו במפורש", note: "שיחות שננטשו אינן נספרות כאן" },
  session_seconds: { label: "דקות הקשבה", note: "מוצג בדקות" },
  turn: { label: "תורות טקסט", note: "בקשות, לא שיחות" },
  voice_turn: { label: "תורות קול", note: "בקשות, לא שיחות" },
  safety_state_1: { label: "ניתוב בטיחות: מצוקה (1)" },
  safety_state_2: { label: "ניתוב בטיחות: חשש לפגיעה (2)" },
  safety_state_3: { label: "ניתוב בטיחות: סכנה מיידית (3)" },
  safety_state_4: { label: "ניתוב בטיחות: חירום מדווח (4)" },
  safety_fail_closed: { label: "כשל הערכת בטיחות (נסגר בטוח)" },
  output_blocked: { label: "תשובות מודל שנחסמו" },
  minor_transition: { label: "מעבר לקטינים" },
  help_page_view: { label: "צפיות בעמוד העזרה" },
  help_click: { label: "לחיצות על עזרה", note: "לחיצה אינה מעידה שהתקבלה עזרה" },
  quick_exit: { label: "יציאות מהירות" },
  disconnect: { label: "ניתוקים" },
  interruption: { label: "הפסקות באמצע דיבור" },
  technical_error: { label: "שגיאות טכניות" },
  provider_error: { label: "שגיאות ספק" },
  provider_timeout: { label: "חריגות זמן של ספק" },
  budget_denied: { label: "סירובים בגלל תקציב" },
  country_denied: { label: "סירובים בגלל מדינה" },
  contact_message_sent: { label: "הודעות לאנשי קשר" },
  memory_saved: { label: "זיכרונות שנשמרו" },
  account_created: { label: "חשבונות שנוצרו" },
  account_deleted: { label: "חשבונות שנמחקו" },
  unpriced_usage: { label: "שימוש ללא מחיר מוגדר", note: "יש להוסיף גרסת מחיר" },
};
export const PERIOD_HE: Record<string, string> = { day: "יממה", week: "שבוע", month: "30 יום" };
export const DIM_HE: Record<string, string> = { day: "יום", country: "מדינה", language: "שפה", channel: "ערוץ" };
export const STATUS_HE: Record<string, string> = { ok: "", zero: "אפס", suppressed: "הוסתר (פחות מ-5)", unavailable: "לא זמין" };

/* ----- Console wording: every status and code a reader may see, in plain Hebrew. ----- */
export type Tone = "ok" | "warn" | "info" | "muted";
export interface StatusLabel {
  label: string;
  tone: Tone;
}

export const ROLE_HE: Record<string, string> = { owner: "בעלים", operations: "תפעול", finance: "כספים", content_reviewer: "סוקר תוכן", safety_reviewer: "סוקר בטיחות", auditor: "מבקר" };
export const LLM_NAME_HE: Record<string, string> = { openai: "OpenAI", anthropic: "Anthropic (Claude)", xai: "xAI (Grok)", fake: "סימולציה" };
export const FLAG_HE: Record<string, string> = { new_ai_sessions: "שיחות AI חדשות", voice: "שיחה קולית", realtime_voice: "קול בזמן אמת (ניסוי סינתטי בלבד)", messaging: "הודעות לאנשי קשר", payments: "תרומות", live_payments: "חיוב אמיתי", memory: "זיכרון פרטי", human_handoff: "העברה לגורם אנושי (נעול)", outage_mode: "מצב תקלה: עזרה סטטית בלבד" };

/** What each admission level means for people who try to start a conversation. */
export const BUDGET_LEVEL_HE: Record<string, StatusLabel> = {
  simulated: { label: "סימולציה: אין הוצאה אמיתית", tone: "muted" },
  no_budget: { label: "לא אושר תקציב: אין שיחות בתשלום", tone: "warn" },
  ok: { label: "בטווח התקין", tone: "ok" },
  notice_50: { label: "נוצל יותר מחצי מהתקרה", tone: "info" },
  economy_75: { label: "נוצלו 75%: מצב חסכוני", tone: "warn" },
  restricted_90: { label: "נוצלו 90%: אין שיחות קול חדשות", tone: "warn" },
  exhausted: { label: "התקרה נוצלה: אין שיחות חדשות", tone: "warn" },
  reserve_exhausted: { label: "התקרה והרזרבה נוצלו", tone: "warn" },
};
export const ARTICLE_STATUS: Record<string, StatusLabel> = {
  draft: { label: "טיוטה", tone: "muted" },
  in_review: { label: "בסקירה", tone: "info" },
  approved: { label: "אושר", tone: "ok" },
  published: { label: "פורסם", tone: "ok" },
  withdrawn: { label: "הוסר", tone: "warn" },
};
export const RESOURCE_STATUS: Record<string, StatusLabel> = {
  draft: { label: "טיוטה", tone: "muted" },
  pending_review: { label: "ממתין לסוקר", tone: "info" },
  approved: { label: "מאושר", tone: "ok" },
  withdrawn: { label: "הוסר", tone: "warn" },
};
export const COUNTRY_STATUS: Record<string, StatusLabel> = {
  planned: { label: "מתוכנן", tone: "muted" },
  review_candidate: { label: "מועמד לסקירה", tone: "info" },
  approved: { label: "מאושר", tone: "ok" },
  suspended: { label: "מושהה", tone: "warn" },
};
export const PROMPT_STATUS: Record<string, StatusLabel> = {
  draft: { label: "טיוטה", tone: "muted" },
  reviewed: { label: "נסקר", tone: "info" },
  active: { label: "פעיל", tone: "ok" },
  retired: { label: "הוצא משימוש", tone: "warn" },
};
export const RESPONSE_REVIEW_HE: Record<string, string> = {
  draft_pending_clinical_review: "טיוטה, ממתינה לסקירה קלינית",
  machine_draft_pending_native_and_clinical_review: "תרגום מכונה, ממתין לדובר השפה ולסקירה קלינית",
};
export const INCIDENT_SEVERITY: Record<string, StatusLabel> = {
  low: { label: "נמוכה", tone: "muted" },
  medium: { label: "בינונית", tone: "info" },
  high: { label: "גבוהה", tone: "warn" },
  critical: { label: "קריטית", tone: "warn" },
};
export const INCIDENT_STATUS: Record<string, StatusLabel> = {
  open: { label: "פתוח", tone: "warn" },
  contained: { label: "מוכל", tone: "info" },
  closed: { label: "סגור", tone: "muted" },
};
export const COST_STATUS: Record<string, StatusLabel> = {
  estimate: { label: "אומדן", tone: "muted" },
  reconciled: { label: "הותאם לחשבונית", tone: "ok" },
};
export const GRANT_STAGE: Record<string, StatusLabel> = {
  prospect: { label: "רעיון", tone: "muted" },
  drafting: { label: "בכתיבה", tone: "info" },
  submitted: { label: "הוגש", tone: "info" },
  awarded: { label: "אושר", tone: "ok" },
  declined: { label: "נדחה", tone: "warn" },
  reporting: { label: "בדיווח", tone: "info" },
  closed: { label: "נסגר", tone: "muted" },
};
export const SPONSOR_STATUS: Record<string, StatusLabel> = {
  prospect: { label: "רעיון", tone: "muted" },
  pledged: { label: "הובטח", tone: "info" },
  received: { label: "התקבל", tone: "ok" },
  canceled: { label: "בוטל", tone: "warn" },
};
export const RELEASE_STATUS: Record<string, StatusLabel> = {
  pending: { label: "ממתין", tone: "muted" },
  approved: { label: "אושר", tone: "ok" },
  rejected: { label: "נדחה", tone: "warn" },
};
/** Falls back to the stored value, so an unknown status is shown as it is instead of being hidden. */
export const statusOf = (map: Record<string, StatusLabel>, value: string | null | undefined): StatusLabel => map[value ?? ""] ?? { label: value || "לא ידוע", tone: "muted" };

/* ----- Traffic: where visits come from, which page, which language. ----- */
export const SOURCE_HE: Record<string, { label: string; kind: string }> = {
  direct: { label: "כניסה ישירה", kind: "הקלדת הכתובת, סימנייה או אפליקציה" },
  google: { label: "גוגל", kind: "מנוע חיפוש" },
  bing: { label: "בינג", kind: "מנוע חיפוש" },
  duckduckgo: { label: "DuckDuckGo", kind: "מנוע חיפוש" },
  yandex: { label: "יאנדקס", kind: "מנוע חיפוש" },
  chatgpt: { label: "ChatGPT", kind: "עוזר בינה מלאכותית" },
  perplexity: { label: "Perplexity", kind: "עוזר בינה מלאכותית" },
  claude: { label: "Claude", kind: "עוזר בינה מלאכותית" },
  gemini: { label: "Gemini", kind: "עוזר בינה מלאכותית" },
  copilot: { label: "Copilot", kind: "עוזר בינה מלאכותית" },
  facebook: { label: "פייסבוק", kind: "רשת חברתית" },
  instagram: { label: "אינסטגרם", kind: "רשת חברתית" },
  whatsapp: { label: "ווטסאפ", kind: "הודעות" },
  telegram: { label: "טלגרם", kind: "הודעות" },
  x: { label: "X (טוויטר)", kind: "רשת חברתית" },
  youtube: { label: "יוטיוב", kind: "רשת חברתית" },
  linkedin: { label: "לינקדאין", kind: "רשת חברתית" },
  tiktok: { label: "טיקטוק", kind: "רשת חברתית" },
  other: { label: "מקור אחר", kind: "לא זוהה" },
};
/** A source label as text for people: a Hebrew name, and for unknown sites or campaigns the host or tag itself. */
export function sourceLabel(source: string): { label: string; code?: string; kind?: string } {
  if (source.startsWith("site:")) return { label: "אתר אחר:", code: source.slice(5), kind: "קישור מאתר אחר" };
  if (source.startsWith("campaign:")) return { label: "קמפיין:", code: source.slice(9), kind: "קישור מסומן" };
  const known = SOURCE_HE[source];
  return known ? { label: known.label, kind: known.kind } : { label: "מקור אחר", code: source };
}
export const PAGE_HE: Record<string, string> = { "/": "עמוד הבית", "/help": "עזרה דחופה", "/about": "אודות", "/privacy": "פרטיות", "/accessibility": "נגישות", "/transparency": "שקיפות", "/resources": "מאמרים", "/settings": "הגדרות", "/donate": "תרומה" };
/** A page label: the real path (shown left to right) with a Hebrew name where one is known. */
export function pageLabel(path: string): { label: string; path?: string } {
  if (path === "(conversation)") return { label: "מסך שיחה" };
  if (path === "(other)") return { label: "עמודים אחרים" };
  const article = /^\/resources\/(he|en|ar|ru)(\/.+)?$/.exec(path);
  if (article) return { label: article[2] ? `מאמר (${LOCALE_HE[article[1]!]})` : `מאמרים (${LOCALE_HE[article[1]!]})`, path };
  return { label: PAGE_HE[path] ?? "", path };
}
export const SIM_PART_HE: Record<string, string> = { llm: "מודל השפה", stt: "זיהוי דיבור", tts: "הפקת קול", email: "דואר אלקטרוני", payments: "תשלומים" };
export const LOCALE_HE: Record<string, string> = { he: "עברית", en: "אנגלית", ar: "ערבית", ru: "רוסית" };
export const LATENCY_HE: Record<string, string> = { text_first_token: "תחילת תשובה בכתב", voice_first_audio: "תחילת תשובה בקול", stt: "זיהוי דיבור", tts_first: "הפקת קול", safety_eval: "בדיקת בטיחות", interruption: "עצירה כשקוטעים את הדיבור" };
