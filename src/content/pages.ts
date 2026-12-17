import type { Locale } from "@/i18n";

/**
 * Long-form page copy (privacy, about, accessibility).
 * STATUS: engineering drafts describing what the software actually does. The privacy text
 * must be reviewed by Israeli counsel before any public use (see docs/LEGAL_REVIEW.md).
 * Arabic and Russian fall back to English until translated and reviewed.
 */
export interface PageSection {
  heading: string;
  paragraphs: string[];
}
export interface PageCopy {
  title: string;
  intro: string;
  sections: PageSection[];
  draftNotice: string;
}

const privacyHe: PageCopy = {
  title: "פרטיות",
  intro: "כתבנו כאן בפשטות מה קורה למידע שלך. איננו מבטיחים אנונימיות מוחלטת או סודיות מוחלטת, וחשוב לנו שיהיה ברור מה כן נשמר, היכן ולכמה זמן.",
  draftNotice: "המסמך הזה הוא טיוטה שממתינה לבדיקה משפטית. הוא מתאר את אופן פעולת המערכת בפועל.",
  sections: [
    {
      heading: "שיחה כאורח",
      paragraphs: [
        "אפשר לשוחח בלי חשבון, בלי שם ובלי טלפון. תוכן השיחה אינו נכתב למסד הנתונים שלנו ואינו מופיע ביומני המערכת.",
        "במהלך השיחה ההקשר שלה מוחזק מוצפן בלשונית הדפדפן שלך בלבד, ומפתח ההצפנה מוחזק בשרת באחסון זמני. בסיום השיחה, אחרי 30 דקות ללא פעילות, או אחרי יציאה מהירה, המפתח נמחק ואי אפשר עוד לקרוא את ההקשר. רענון הדף או סגירת הלשונית מוחקים את השיחה מהמסך.",
        "הקלטות קול אינן נשמרות. הקול מעובד בזיכרון כדי להפוך אותו לטקסט ונמחק מיד.",
      ],
    },
    {
      heading: "עיבוד אצל ספק בינה מלאכותית",
      paragraphs: [
        "כדי לענות, ההודעות שלך (ובשיחה קולית גם הקול) נשלחות לעיבוד אצל ספק בינה מלאכותית חיצוני, שהשרתים שלו עשויים להיות מחוץ לישראל. ספקים שומרים לעיתים נתונים לזמן מוגבל לצורכי אבטחה ומניעת שימוש לרעה, בהתאם לתנאיהם. איננו מאמנים מודלים על שיחות של משתמשים.",
        "הספק כיום הוא OpenAI, דרך ממשק התכנות שלה (API). לפי המדיניות שהיא מפרסמת, נתונים שנשלחים דרך הממשק אינם משמשים לאימון המודלים שלה, ונשמרים אצלה עד 30 יום לצורך איתור שימוש לרעה, אלא אם החוק מחייב אחרת; תמלול של דיבור אינו נשמר לצורך זה. המדיניות המלאה: https://developers.openai.com/api/docs/guides/your-data . אם נחליף ספק, נעדכן כאן לפני כן.",
      ],
    },
    {
      heading: "מה כן נשמר",
      paragraphs: [
        "נתונים מצרפיים בלבד: כמה שיחות התחילו, כמה זמן נמשכו בסך הכול, באיזו שפה ובאיזה ערוץ, וכמה פעמים הוצגה עזרה. הנתונים נשמרים לפי שעה ואינם מקושרים לאדם, למכשיר או לשיחה מסוימת.",
        "ספירת כניסות: האתר סופר בעצמו כמה פעמים נפתח כל עמוד, מאיזה אתר הגיעו (שם האתר בלבד, למשל מנוע חיפוש) ובאיזו שפה. אין באתר קוד מעקב של חברה אחרת ואין עוגיות מעקב. כדי לספור מבקר פעם אחת ביום נשמר ליממה אחת, בזיכרון זמני בלבד, קוד מעורבל שאי אפשר לשחזר ממנו את הכתובת שלך; במסד הנתונים נשמרים סכומים בלבד.",
        "כתובת ה-IP משמשת לזמן קצר להגבלת קצב בלבד, בצורה מגובבת שמתחלפת מדי יום, ואינה נשמרת ביומנים שלנו.",
        "העדפות תצוגה (שפה, ערכת צבעים, גודל טקסט, מדינה) נשמרות בעוגיות בדפדפן שלך.",
      ],
    },
    {
      heading: "חשבון, זיכרון ואנשי קשר (לא חובה)",
      paragraphs: [
        "חשבון נוצר רק בפעולה מפורשת שלך ואינו כולל שם, טלפון או דוא״ל, אלא קוד שחזור בלבד. אורח לעולם אינו הופך למשתמש רשום בלי שביקש זאת.",
        "זיכרון פרטי כולל רק עובדות שבחרת לשמור. הן נשמרות מוצפנות, ואפשר לצפות בהן, לערוך, למחוק כל אחת בנפרד, לייצא ולמחוק את החשבון כולו.",
        "כתובת דוא״ל של איש קשר מהימן נשמרת מוצפנת, רק אחרי הסכמתך ורק אחרי שאיש הקשר אישר בעצמו. הודעה נשלחת רק אחרי שראית אותה ואישרת את שליחתה. תוכן שיחות אינו נשלח לאיש קשר לעולם. מיקום מצורף רק אם ביקשת זאת עבור הודעה מסוימת, ואינו נשמר אצלנו.",
        "מחיקה מסירה את המידע מהמערכת הפעילה מיד. בגיבויים מוצפנים הוא נמחק עם פקיעת הגיבוי, לכל היותר בתוך 35 יום.",
      ],
    },
    {
      heading: "מה איננו עושים",
      paragraphs: [
        "אין באתר פרסומות, פיקסלים של רשתות חברתיות, הקלטת מסך או כלי מעקב של צד שלישי.",
        "איננו מאתרים מיקום באופן אוטומטי. המדינה נקבעת רק לפי בחירתך.",
        "איננו יכולים להזעיק עזרה, להתקשר או לשלוח הודעות בשמך באופן אוטומטי.",
      ],
    },
    {
      heading: "יציאה מהירה והיסטוריית גלישה",
      paragraphs: [
        "כפתור ״יציאה מהירה״ עוצר את השיחה, מוחק אותה מהמסך ומחליף את העמוד הנוכחי בעמוד ניטרלי. הוא אינו מוחק את היסטוריית הגלישה של הדפדפן: מי שיבדוק את ההיסטוריה עלול לראות שביקרת באתר. אפשר למחוק את ההיסטוריה מהגדרות הדפדפן או לגלוש במצב פרטי.",
      ],
    },
    {
      heading: "תרומות",
      paragraphs: ["תרומה מתבצעת אצל ספק סליקה. פרטי כרטיס אינם מגיעים אלינו ואינם נשמרים אצלנו. רשומות התרומות נשמרות בנפרד לחלוטין מנתוני השימוש, ואינן מקושרות לשיחות או לחשבונות."],
    },
    {
      heading: "גיל",
      paragraphs: ["בשלב זה השירות מיועד לבני 18 ומעלה, לפי הצהרה פשוטה ובלי איסוף תאריך לידה. עמוד העזרה פתוח לכולם, בכל גיל."],
    },
  ],
};

const privacyEn: PageCopy = {
  title: "Privacy",
  intro: "This page says plainly what happens to your information. We do not promise absolute anonymity or absolute confidentiality, and we want it to be clear what is kept, where and for how long.",
  draftNotice: "This document is a draft awaiting legal review. It describes how the system actually works.",
  sections: [
    {
      heading: "Talking as a guest",
      paragraphs: [
        "You can talk without an account, a name or a phone number. The content of the conversation is not written to our database and does not appear in our system logs.",
        "During the conversation its context is held, encrypted, only in your browser tab, and the encryption key is held on the server in temporary storage. When the conversation ends, after 30 minutes without activity, or after a quick exit, the key is destroyed and the context can no longer be read. Refreshing the page or closing the tab removes the conversation from the screen.",
        "Voice recordings are not stored. Audio is processed in memory to turn it into text and discarded immediately.",
      ],
    },
    {
      heading: "Processing by an AI provider",
      paragraphs: [
        "To reply, your messages (and, in a voice conversation, your voice) are sent for processing to an external AI provider whose servers may be outside Israel. Providers sometimes keep data for a limited time for security and abuse prevention, under their own terms. We do not train models on user conversations.",
        "The provider is currently OpenAI, through its programming interface (API). According to the policy it publishes, data sent through the interface is not used to train its models and is kept for up to 30 days to detect abuse, unless the law requires otherwise; speech transcription is not kept for that purpose. Full policy: https://developers.openai.com/api/docs/guides/your-data . If we change provider, we will update this page first.",
      ],
    },
    {
      heading: "What is kept",
      paragraphs: [
        "Aggregate figures only: how many conversations started, how long they lasted in total, in which language and channel, and how often help was shown. They are stored per hour and are not linked to a person, a device or a specific conversation.",
        "Page counts: the site itself counts how often each page is opened, which site the visit came from (the site's name only, for example a search engine) and in which language. There is no tracking code from any other company and no tracking cookie. To count a visitor once a day, a scrambled code that cannot be turned back into your address is held for one day in temporary memory only; the database keeps totals only.",
        "Your IP address is used briefly for rate limiting only, in a hashed form that rotates daily, and is not kept in our logs.",
        "Display preferences (language, colour theme, text size, country) are stored in cookies in your browser.",
      ],
    },
    {
      heading: "Account, memory and contacts (optional)",
      paragraphs: [
        "An account is created only by your explicit action and holds no name, phone or e-mail, only a recovery code. A guest is never turned into a registered user without asking for it.",
        "Private memory holds only facts you chose to save. They are stored encrypted, and you can view, edit, delete each one, export them, and delete the whole account.",
        "A trusted contact's e-mail address is stored encrypted, only after your consent and only after the contact confirmed themselves. A message is sent only after you have seen it and confirmed sending. Conversation content is never sent to a contact. Location is attached only if you asked for it for one specific message, and we do not keep it.",
        "Deletion removes the information from the live system immediately. In encrypted backups it disappears when the backup expires, within 35 days at most.",
      ],
    },
    {
      heading: "What we do not do",
      paragraphs: [
        "The site has no advertising, no social-network pixels, no session recording and no third-party tracking tools.",
        "We do not locate you automatically. The country is set only by your choice.",
        "We cannot summon help, place calls or send messages on your behalf automatically.",
      ],
    },
    {
      heading: "Quick exit and browsing history",
      paragraphs: [
        "The “Quick exit” button stops the conversation, removes it from the screen and replaces the current page with a neutral one. It does not erase your browser history: someone who checks the history may see that you visited this site. You can clear the history in your browser settings or browse in private mode.",
      ],
    },
    {
      heading: "Donations",
      paragraphs: ["A donation is made with a payment provider. Card details never reach us and are not stored by us. Donation records are kept completely separate from usage data and are not linked to conversations or accounts."],
    },
    {
      heading: "Age",
      paragraphs: ["For now the service is for people aged 18 and over, by simple self-declaration and without collecting a date of birth. The help page is open to everyone, at any age."],
    },
  ],
};

const aboutHe: PageCopy = {
  title: "אודות",
  intro: "זהו מקום לדבר, בכל שעה. מי שמקשיב הוא מערכת בינה מלאכותית.",
  draftNotice: "השירות נמצא בשלב בדיקה פרטי וטרם נפתח לציבור.",
  sections: [
    { heading: "מה זה כן", paragraphs: ["הקשבה חמה וללא שיפוטיות, בכתב או בקול, בחינם, בלי הרשמה ובלי צורך למסור שם או טלפון.", "מקום לפרוק, לחשוב בקול ולהרגיש קצת פחות לבד ברגע קשה."] },
    { heading: "מה זה לא", paragraphs: ["זה אינו טיפול נפשי, אינו שירות רפואי ואינו תחליף לאנשי מקצוע או לאנשים קרובים.", "אין כאן מוקדן אנושי. השירות אינו מוקד חירום, אינו מנוטר על ידי בני אדם ואינו יכול להזעיק עזרה בשמך.", "הבינה המלאכותית יכולה לטעות. היא אינה מאבחנת ואינה ממליצה על תרופות."] },
    { heading: "למי זה מיועד", paragraphs: ["בשלב הראשון: לבני 18 ומעלה שנמצאים בישראל. עמוד העזרה, עם דרכי פנייה לגורמי סיוע אנושיים, פתוח לכולם."] },
    { heading: "מימון", paragraphs: ["השירות ניתן בחינם ונשען על תרומות ומענקים. תורמים ונותני חסות אינם מקבלים גישה למידע על משתמשים, ואין פרסומות בשיחות. היקף השירות מוגבל בתקציב, ואיננו מבטיחים זמינות בלתי מוגבלת."] },
  ],
};

const aboutEn: PageCopy = {
  title: "About",
  intro: "This is a place to talk, at any hour. The listener is an AI system.",
  draftNotice: "The service is in a private testing phase and has not opened to the public.",
  sections: [
    { heading: "What it is", paragraphs: ["Warm, non-judgmental listening, in writing or by voice, free, without sign-up and without giving a name or phone number.", "A place to let things out, think aloud and feel a little less alone in a hard moment."] },
    { heading: "What it is not", paragraphs: ["It is not therapy, not a medical service, and not a substitute for professionals or for the people close to you.", "There is no human operator. The service is not an emergency line, is not monitored by people and cannot summon help on your behalf.", "The AI can be wrong. It does not diagnose and does not recommend medication."] },
    { heading: "Who it is for", paragraphs: ["In the first phase: people aged 18 and over who are in Israel. The help page, with ways to reach human support services, is open to everyone."] },
    { heading: "Funding", paragraphs: ["The service is free and relies on donations and grants. Donors and sponsors get no access to information about users, and there is no advertising in conversations. The service is limited by its budget, and we do not promise unlimited availability."] },
  ],
};

const a11yHe: PageCopy = {
  title: "נגישות",
  intro: "חשוב לנו שכל אחד ואחת יוכלו להשתמש בשירות. האתר נבנה לפי הנחיות WCAG 2.2 ברמה AA.",
  draftNotice: "הצהרה זו מתארת את מה שנבנה ונבדק באופן אוטומטי. בדיקה ידנית עם משתמשי טכנולוגיות מסייעות טרם בוצעה.",
  sections: [
    { heading: "מה קיים", paragraphs: ["תמיכה מלאה במקלדת, כולל קישור דילוג לתוכן ומחוון מיקוד ברור.", "תאימות לקוראי מסך: כותרות, תוויות ואזורי הודעה חיה לתשובות חדשות.", "כיווניות מלאה מימין לשמאל ומשמאל לימין.", "תצוגה כהה, ניגודיות גבוהה ושלושה גדלי טקסט, בעמוד ההגדרות. האתר נשאר שמיש בהגדלה של 200%.", "צמצום תנועה לפי הגדרת המכשיר או לפי בחירה בהגדרות.", "כפתורים ויעדי מגע גדולים.", "בשיחה קולית כל מה שנאמר מוצג גם ככתוב, ואפשר לעבור לכתיבה בכל רגע."] },
    { heading: "קיצורי מקלדת", paragraphs: ["Enter שולח הודעה, ו-Shift+Enter יורד שורה.", "Shift+Escape, או Escape פעמיים ברצף, מפעיל יציאה מהירה."] },
    { heading: "נתקלת בבעיה?", paragraphs: ["נשמח לשמוע ולתקן. פרטי יצירת קשר יפורסמו כאן לפני פתיחת השירות לציבור, יחד עם שם רכז/ת הנגישות."] },
  ],
};

const a11yEn: PageCopy = {
  title: "Accessibility",
  intro: "We want everyone to be able to use this service. The site is built to the WCAG 2.2 guidelines at level AA.",
  draftNotice: "This statement describes what was built and tested automatically. Manual testing with users of assistive technology has not been done yet.",
  sections: [
    { heading: "What is in place", paragraphs: ["Full keyboard support, including a skip-to-content link and a clear focus indicator.", "Screen-reader support: headings, labels and live regions for new replies.", "Full right-to-left and left-to-right layout.", "Dark display, high contrast and three text sizes, on the Settings page. The site stays usable at 200% zoom.", "Reduced motion, following your device setting or your choice in Settings.", "Large buttons and touch targets.", "In a voice conversation everything spoken is also shown as text, and you can switch to writing at any moment."] },
    { heading: "Keyboard shortcuts", paragraphs: ["Enter sends a message, Shift+Enter adds a new line.", "Shift+Escape, or Escape twice in a row, triggers a quick exit."] },
    { heading: "Found a problem?", paragraphs: ["We want to hear about it and fix it. Contact details will be published here before the service opens to the public, together with the name of the accessibility coordinator."] },
  ],
};

const PAGES = {
  privacy: { he: privacyHe, en: privacyEn },
  about: { he: aboutHe, en: aboutEn },
  accessibility: { he: a11yHe, en: a11yEn },
} as const;

export type StaticPage = keyof typeof PAGES;

export function pageCopy(page: StaticPage, locale: Locale): { copy: PageCopy; fallback: boolean } {
  const set = PAGES[page] as Partial<Record<Locale, PageCopy>>;
  const copy = set[locale];
  return copy ? { copy, fallback: false } : { copy: PAGES[page].en, fallback: true };
}
