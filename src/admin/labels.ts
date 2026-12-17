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
