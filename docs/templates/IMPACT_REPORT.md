# Impact report template / תבנית דוח השפעה

Status: reusable template — contains no figures; nothing here has been reported to anyone; not reviewed by counsel or clinicians.

Source documents: [FUNDING.md](../FUNDING.md) · [DATA_FLOWS.md](../DATA_FLOWS.md) · [RETENTION.md](../RETENTION.md) · [LEGAL_REVIEW.md](../LEGAL_REVIEW.md)

## The rule

**Never fabricate or estimate impact.** Every figure in a report built from this template is copied from the system screen named next to it, for the stated period, on the stated date. If the screen shows "unavailable", "suppressed" or test-only data, the report says exactly that. A blank is honest; a guess is not.

Further rules:

- The service counts conversations and events. It does not count people and has no way to. Never write "people helped", "users", "lives" or similar.
- A tap on a help link shows only that a link was tapped. It does not show that a call was made or that help was received.
- Never include simulated or sandbox data. The admin screens show simulated values in a separate column; leave that column out.
- Never undo suppression. If a breakdown cell is hidden because it is small, it stays hidden; do not derive it from totals. Breakdown and filtered values are deliberately shifted by a few units to protect people, so present them as approximate; only unfiltered totals are exact.
- No stories, quotes or testimonials: conversations are not stored, so any quote would be invented. No claims about outcomes, clinical benefit, prevention or lives saved.
- State the review status as it is on the day of the report.

## Where each figure comes from

| Figure | Screen | How to read it |
|---|---|---|
| Conversations started | `/admin`, counter `session_started`; public equivalent on `/transparency` | Choose the period; copy the current value, not the simulated one |
| Listening minutes | `/admin`, counter `session_seconds` converted to minutes; public equivalent on `/transparency` | Covers only conversations that were ended deliberately; say so |
| Average conversation length | `/admin`: `session_seconds` divided by `session_ended` | Same caveat |
| Languages | `/admin/metric/session_started`, grouped by language | Copy as shown, including "suppressed" |
| Channels | `/admin/metric/session_started`, grouped by channel | Text and voice |
| Help page views and help taps | `/admin`, counters `help_page_view` and `help_click` | Always with the sentence that taps do not prove outcomes |
| Safety routing counts | `/admin`, safety counters | Include only with the clinical reviewer's written agreement; never as evidence of "crises handled" |
| Technical reliability | `/admin`, provider errors, timeouts and the latency table | Measured samples only |
| Spend on AI providers | `/admin/finance`, usage and cost by provider | Say whether the month is "estimate" or "reconciled" |
| Cost per minute and per conversation | `/admin/finance` | Only when the screen shows a measured value |
| Pledged, received, refunded, consumed | `/admin/finance`; public equivalent on `/transparency` | Per currency; never add currencies together |
| Funded minutes | `/admin/finance` | Only when calculated from measured cost; otherwise "not available" |
| Professional review status | `/admin/release` | Copy the status and date of each area |
| Support directory status | `/admin/safety` | Approved entries and their expiry dates |

---

## עברית

### דוח השפעה: עזרה נפשית

**תקופת הדוח:** [מתאריך עד תאריך] · **הופק בתאריך:** [תאריך] · **הוכן על ידי:** [שם ותפקיד]
**מוגש אל:** [שם הגורם המממן] · **מטעם:** [שם הישות המשפטית], [מספר הרישום]

**הכלל שמנחה את הדוח:** לעולם איננו ממציאים או מעריכים השפעה. כל נתון הועתק ממסך המערכת שמצוין לצידו, וכשנתון אינו זמין, כתוב שאינו זמין.

#### מה השירות ומה הוא איננו

״עזרה נפשית״ הוא שירות הקשבה חינמי שמופעל בידי בינה מלאכותית. הוא אינו טיפול נפשי, אינו שירות רפואי ואינו מוקד חירום. אין בו מוקדן אנושי, והוא אינו יכול להזעיק עזרה. שלב השירות בתקופת הדוח: [הרצה פרטית / פיילוט מוגבל / אחר].

#### שימוש

| מדד | ערך | מקור |
|---|---|---|
| שיחות שהתחילו | [ערך / לא זמין] | `/admin` |
| דקות הקשבה | [ערך / לא זמין] | `/admin` |
| משך שיחה ממוצע | [ערך / לא זמין] | `/admin` |
| חלוקה לפי שפה | [פירוט כפי שמוצג, כולל תאים מוסתרים] | `/admin/metric/session_started` |
| חלוקה לפי ערוץ | [פירוט כפי שמוצג] | `/admin/metric/session_started` |
| צפיות בעמוד העזרה ולחיצות על דרכי פנייה | [ערכים / לא זמין] | `/admin` |
| תקלות ספק, זמני תגובה מדודים והפסקות שירות | [כפי שמוצג / לא נמדד] | `/admin` |

כך יש לקרוא את הנתונים: אנחנו סופרים שיחות ואירועים ולא אנשים, ולכן אין בדוח מספר משתמשים. לחיצה על קישור עזרה אינה מעידה שהאדם קיבל עזרה. דקות ההקשבה כוללות רק שיחות שהסתיימו באופן יזום. נתוני בדיקה אינם נכללים.

#### כספים

| סעיף | ערך | מטבע | מקור |
|---|---|---|---|
| הובטח וטרם התקבל | [ערך] | [מטבע] | `/admin/finance` |
| התקבל | [ערך] | [מטבע] | `/admin/finance` |
| הוחזר | [ערך] | [מטבע] | `/admin/finance` |
| נוצל | [ערך] | [מטבע] | `/admin/finance` |
| עלות מדודה לדקת הקשבה | [ערך / לא זמין] | [מטבע] | `/admin/finance` |
| דקות ממומנות לפי עלות מדודה | [ערך / לא זמין] | — | `/admin/finance` |

#### תקציב מול ביצוע

| סעיף | מתוכנן | בפועל | מקור הנתון בפועל |
|---|---|---|---|
| שימוש בבינה מלאכותית | [ערך] | [ערך] | `/admin/finance`, לאחר התאמה לחשבונית |
| אירוח | [ערך] | [ערך] | [חשבונית] |
| מסד נתונים | [ערך] | [ערך] | [חשבונית] |
| מטמון וניהול שיחות | [ערך] | [ערך] | [חשבונית] |
| ניטור | [ערך] | [ערך] | [חשבונית] |
| כוח אדם | [ערך] | [ערך] | [מקור] |
| בקרת תוכן ובטיחות | [ערך] | [ערך] | [מקור] |
| ייעוץ משפטי | [ערך] | [ערך] | [חשבונית] |
| ליווי קליני | [ערך] | [ערך] | [חשבונית] |
| ביטוח | [ערך] | [ערך] | [פוליסה] |
| תמיכה ופניות | [ערך] | [ערך] | [מקור] |

#### אבני דרך וסקירות מקצועיות

- אבני דרך: [לכל אבן דרך: תיאור, תאריך יעד, סטטוס (הושלם / בתהליך / נדחה) וקישור לראיה].
- סקירות: [לכל אחד מהתחומים בריאות הנפש, מניעת משבר, עבודה סוציאלית, אבטחת מידע ומשפט: סטטוס (ממתין / אושר / נדחה), שם הסוקר ורישיונו ותאריך, כפי שמופיע ב-`/admin/release`].

#### מגבלות ופרטיות

- בינה מלאכותית עלולה לטעות, והשירות אינו מחליף טיפול או שירותי חירום.
- איננו מודדים תוצאות ברמת הפרט, ולכן הדוח אינו טוען לשיפור במצבם של אנשים.
- [מגבלות נוספות שהתגלו בתקופה: תקלות, שפות שטרם נבדקו, רשומות סיוע שפג תוקפן.]
- תוכן שיחות של אורחים לא נשמר אצלנו, והדוח מבוסס על נתונים מצרפיים בלבד.
- ספק העיבוד: [שם הספק ותנאי השמירה לפי ההסכם].
- אירועי אבטחה או פרטיות בתקופה: [אין / פירוט ללא מידע אישי].

#### התאמה לקהל

| קהל | מה לכלול | מה להשמיט |
|---|---|---|
| קרנות | אבני דרך, תקציב מול ביצוע, סטטוס סקירות | מסקנות על השפעה |
| רשויות מקומיות | נתוני השירות כולו, שפות | פילוח לפי יישוב; אינו קיים |
| מעסיקים | נתוני השירות כולו | כל נתון על עובדי המעסיק; אינו קיים |
| מוסדות אקדמיים | נתוני השירות כולו, מגבלות המדידה | הצגת הנתונים כממצא מחקרי |
| ארגוני בריאות | גבולות השירות, סטטוס הסקירה הקלינית | מונחים קליניים ותוצאות טיפוליות |
| תוכניות זיכויי ענן | יחידות שימוש מדודות וניצול הזיכוי | תחזיות שלא נמדדו |

---

## English

### Impact report: Ezra Nafshit

**Reporting period:** [FROM – TO] · **Produced on:** [DATE] · **Prepared by:** [NAME AND ROLE]
**Submitted to:** [FUNDER NAME] · **On behalf of:** [LEGAL ENTITY NAME], [REGISTRATION NUMBER]

**The rule behind this report:** we never fabricate or estimate impact. Every figure was copied from the system screen named beside it; where a figure is not available, the report says so.

#### What the service is and is not

Ezra Nafshit (עזרה נפשית) is a free listening service run by an AI system. It is not therapy, not a medical service and not an emergency line. It has no human operator and cannot summon help. Stage during the period: [PRIVATE TESTING / LIMITED PILOT / OTHER].

#### Use

| Measure | Value | Source |
|---|---|---|
| Conversations started | [VALUE / NOT AVAILABLE] | `/admin` |
| Listening minutes | [VALUE / NOT AVAILABLE] | `/admin` |
| Average conversation length | [VALUE / NOT AVAILABLE] | `/admin` |
| Split by language | [BREAKDOWN AS SHOWN, INCLUDING SUPPRESSED CELLS] | `/admin/metric/session_started` |
| Split by channel | [BREAKDOWN AS SHOWN] | `/admin/metric/session_started` |
| Help page views and taps on help contact options | [VALUES / NOT AVAILABLE] | `/admin` |
| Provider failures, measured response times and outages | [AS SHOWN / NOT MEASURED] | `/admin` |

How to read these: we count conversations and events, not people, so the report has no user count. A tap on a help link does not show that the person received help. Listening minutes cover only conversations that were ended deliberately. Test data is excluded.

#### Finance

| Item | Value | Currency | Source |
|---|---|---|---|
| Pledged, not yet received | [VALUE] | [CURRENCY] | `/admin/finance` |
| Received | [VALUE] | [CURRENCY] | `/admin/finance` |
| Refunded | [VALUE] | [CURRENCY] | `/admin/finance` |
| Consumed | [VALUE] | [CURRENCY] | `/admin/finance` |
| Measured cost per listening minute | [VALUE / NOT AVAILABLE] | [CURRENCY] | `/admin/finance` |
| Funded minutes at measured cost | [VALUE / NOT AVAILABLE] | — | `/admin/finance` |

#### Budget against actual

| Line | Planned | Actual | Source of the actual figure |
|---|---|---|---|
| AI usage | [VALUE] | [VALUE] | `/admin/finance`, after invoice reconciliation |
| Hosting | [VALUE] | [VALUE] | [INVOICE] |
| Database | [VALUE] | [VALUE] | [INVOICE] |
| Cache and session coordination | [VALUE] | [VALUE] | [INVOICE] |
| Monitoring | [VALUE] | [VALUE] | [INVOICE] |
| Staffing | [VALUE] | [VALUE] | [SOURCE] |
| Moderation and safety review | [VALUE] | [VALUE] | [SOURCE] |
| Legal | [VALUE] | [VALUE] | [INVOICE] |
| Clinical advice and review | [VALUE] | [VALUE] | [INVOICE] |
| Insurance | [VALUE] | [VALUE] | [POLICY] |
| Support and enquiries | [VALUE] | [VALUE] | [SOURCE] |

#### Milestones and professional reviews

- Milestones: [FOR EACH MILESTONE: DESCRIPTION, TARGET DATE, STATUS (DONE / IN PROGRESS / DELAYED) AND EVIDENCE LINK].
- Reviews: [FOR EACH OF MENTAL HEALTH, CRISIS PREVENTION, SOCIAL WORK, SECURITY AND LAW: STATUS (PENDING / APPROVED / REJECTED), REVIEWER NAME AND LICENCE, DATE, AS SHOWN ON `/admin/release`].

#### Limitations and privacy

- AI can be wrong, and the service does not replace therapy or emergency services.
- We do not measure individual outcomes, so this report makes no claim that anyone's situation improved.
- [FURTHER LIMITATIONS FOUND IN THE PERIOD: failures, languages not yet reviewed, expired support entries.]
- Guest conversation content was not stored by us; this report rests on aggregate figures only.
- Processing provider: [PROVIDER NAME AND RETENTION TERMS PER CONTRACT].
- Security or privacy incidents in the period: [NONE / DESCRIPTION WITHOUT PERSONAL DATA].

#### Adapt for audience

| Audience | Include | Leave out |
|---|---|---|
| Foundations | Milestones, budget against actual, review status | Conclusions about impact |
| Municipalities | Whole-service figures, languages | Breakdown by locality; it does not exist |
| Employers | Whole-service figures | Anything about the employer's staff; it does not exist |
| Universities | Whole-service figures, limits of measurement | Presenting the figures as a research finding |
| Health organisations | The service's boundaries, clinical review status | Clinical terms and treatment outcomes |
| Cloud credit programs | Metered usage units and credit consumption | Forecasts that were not measured |
