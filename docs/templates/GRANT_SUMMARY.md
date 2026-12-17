# Grant summary template / תבנית תקציר לבקשת מענק

Status: reusable template — not sent to anyone; not reviewed by counsel, clinicians or an accountant. Fill every [PLACEHOLDER] from a real source or delete the line. Do not send while a placeholder remains.

Source documents: [FUNDING.md](../FUNDING.md) · [DATA_FLOWS.md](../DATA_FLOWS.md) · [LEGAL_REVIEW.md](../LEGAL_REVIEW.md) · [COUNTRY_EXPANSION.md](../COUNTRY_EXPANSION.md)

Rules for whoever fills this in:

- Figures come only from `/admin`, `/admin/finance` and `/transparency`. If a figure shows "unavailable" or is test data, write that it is not yet available. Never estimate.
- The service counts conversations and events, not people. Do not convert conversations into "people helped".
- A tap on a help link shows that a link was tapped. It does not show that anyone received help.
- Do not describe the service as therapy, treatment, a medical service, a crisis line or a monitored service.
- Do not state or imply tax deductibility unless [SECTION 46 APPROVAL REFERENCE] is real and attached.

---

## עברית

### תקציר בקשה למענק: עזרה נפשית

**מגיש הבקשה:** [שם הישות המשפטית], [סוג הישות ומספר הרישום]
**איש קשר:** [שם, תפקיד, דוא״ל, טלפון]
**תאריך:** [תאריך] · **הסכום המבוקש:** [סכום ומטבע] · **לתקופה:** [מתאריך עד תאריך]

#### מה אנחנו עושים

״עזרה נפשית״ הוא שירות הקשבה חינמי שמופעל בידי בינה מלאכותית. אפשר לכתוב או לדבר בכל שעה, בלי הרשמה ובלי למסור שם או מספר טלפון. המטרה פשוטה: שיהיה למי לפנות ברגע של בדידות, עומס, אבל או דאגה, ושמי שצריך עזרה אנושית ימצא בקלות את הגורמים המתאימים.

חשוב לנו לומר גם מה השירות איננו. הוא אינו טיפול נפשי, אינו שירות רפואי ואינו מוקד חירום. אין מאחוריו מוקדן אנושי, אף אחד אינו עוקב אחר השיחות, והמערכת אינה יכולה להזעיק עזרה בשמו של אדם. בראש האתר יש כפתור קבוע שמוביל לעמוד עזרה עם דרכי פנייה לגורמי סיוע אנושיים.

#### היכן אנחנו נמצאים היום

- שלב: [הרצה פרטית סגורה / פיילוט מוגבל / אחר], החל מ-[תאריך].
- קהל היעד בשלב זה: בגירים שנמצאים בישראל. עמוד העזרה פתוח לכולם.
- שפות: עברית. ערבית, רוסית ואנגלית קיימות בממשק; התרגום לערבית ולרוסית הוא טיוטה שממתינה לבדיקה של דוברי השפה.
- אישורים מקצועיים: [פירוט לכל תחום: בריאות הנפש, מניעת משבר, עבודה סוציאלית, אבטחת מידע, משפט. לכתוב ״ממתין״ כשאין אישור חתום].

#### למה מיועד המענק

[שתיים עד ארבע מטרות מדידות, כל אחת עם תאריך יעד. לדוגמה: השלמת סקירה קלינית של נוסחי התגובה במצבי סיכון; בדיקת חדירות חיצונית; הפעלת פיילוט ל-[היקף] שיחות בחודש למשך [תקופה].]

#### שימוש שאפשר למדוד

| מדד | ערך | תקופה | מקור |
|---|---|---|---|
| שיחות שהתחילו | [מספר / טרם זמין] | [תקופה] | `/admin` |
| דקות הקשבה | [מספר / טרם זמין] | [תקופה] | `/admin` |
| חלוקה לפי שפה | [פירוט / טרם זמין] | [תקופה] | `/admin/metric/session_started` |
| חלוקה לפי ערוץ (כתיבה / דיבור) | [פירוט / טרם זמין] | [תקופה] | `/admin/metric/session_started` |
| צפיות בעמוד העזרה ולחיצות על דרכי פנייה | [מספר / טרם זמין] | [תקופה] | `/admin` |

הערות שחייבות להופיע לצד הטבלה: איננו סופרים אנשים אלא שיחות ואירועים, ולכן אין לנו נתון על מספר המשתמשים. לחיצה על קישור עזרה אינה מעידה שהאדם קיבל עזרה. דקות ההקשבה נרשמות רק בשיחות שהסתיימו באופן יזום. נתוני בדיקה מסומנים בנפרד ואינם נכללים.

#### תקציב

| סעיף | בסיס החישוב | סכום חודשי | הערות |
|---|---|---|---|
| עלות בינה מלאכותית לדקה | עלות מדודה מתוך `/admin/finance`: [ערך / טרם נמדדה] | — | אין להשתמש באומדן |
| שימוש בבינה מלאכותית | [דקות מתוכננות] × העלות המדודה לדקה | [סכום] | |
| אירוח | [הצעת מחיר / חשבונית] | [סכום] | |
| מסד נתונים | [הצעת מחיר / חשבונית] | [סכום] | |
| מטמון וניהול שיחות | [הצעת מחיר / חשבונית] | [סכום] | |
| ניטור | [הצעת מחיר / חשבונית] | [סכום] | |
| כוח אדם | [תפקידים והיקף משרה] | [סכום] | |
| בקרת תוכן ובטיחות | [היקף] | [סכום] | |
| ייעוץ משפטי | [הצעת מחיר] | [סכום] | |
| ליווי קליני | [הצעת מחיר] | [סכום] | |
| ביטוח | [הצעת מחיר] | [סכום] | |
| תמיכה ופניות | [היקף] | [סכום] | |
| **סך הכול** | | [סכום] | |

#### מגבלות שחשוב שתכירו

- מדובר בבינה מלאכותית, והיא עלולה לטעות, לפספס מצוקה או להגיב באופן לא מתאים. בנינו שכבות הגנה, אך הן אינן מושלמות.
- השירות אינו מחליף טיפול, אנשי מקצוע או שירותי חירום.
- [סטטוס הסקירות המקצועיות והמשפטיות. אם טרם הושלמו, לכתוב זאת במפורש.]
- היקף השירות מוגבל בתקציב, ואיננו מתחייבים לזמינות בלתי מוגבלת.
- איננו מודדים תוצאות ברמת הפרט, ולכן איננו יכולים להוכיח שהשירות שיפר את מצבו של אדם מסוים.

#### פרטיות

- תוכן השיחות של אורחים אינו נשמר אצלנו, לא בכתב ולא בהקלטה. אין במערכת מאגר של שיחות.
- כדי להשיב, הטקסט (ובשיחה קולית גם הקול) מעובד אצל ספק בינה מלאכותית חיצוני: [שם הספק, מיקום העיבוד ותנאי השמירה לפי ההסכם]. איננו מבטיחים אנונימיות מוחלטת.
- אין חובה למסור שם, טלפון או דוא״ל. חשבון, למי שבוחר בכך, מזוהה בקוד שחזור בלבד.
- נשמרים נתונים מצרפיים לפי שעה בלבד, ותאים קטנים מוסתרים בדוחות.
- אין באתר פרסומות, פיקסלים או כלי מעקב של צד שלישי.
- תורמים ונותני חסות אינם מקבלים מידע על משתמשים, משום שמידע כזה אינו נאסף.

#### דיווח לגורם המממן

[תדירות הדיווח]. הדיווח יכלול נתונים מצרפיים בלבד, לפי תבנית דוח ההשפעה, ולא יכלול מידע על אנשים.

#### התאמה לקהל

| קהל | מה להדגיש | מה להוסיף | ממה להיזהר |
|---|---|---|---|
| קרנות | התאמה לייעוד הקרן, תקציב, ממשל, סטטוס הסקירות | לוח זמנים ואבני דרך | הבטחות על השפעה שלא נמדדה |
| רשויות מקומיות | נגישות לתושבים, שפות, הפניה לשירותים מקומיים | [שירותי הרווחה המקומיים שאומתו] | התחייבות לדווח על תושבי הרשות; אין נתון כזה |
| מעסיקים | מענה ראשוני לעובדים מחוץ לשעות העבודה | הבהרה שאין דיווח לפי מעסיק | רמז שהמעסיק יקבל מידע על עובדים |
| מוסדות אקדמיים | זמינות לסטודנטים בגירים, שפות | תנאים לשיתוף פעולה מחקרי ואישור ועדת אתיקה | שימוש בשיחות למחקר; הן אינן נשמרות |
| ארגוני בריאות | גבולות השירות, הפניה לגורמים מקצועיים | הזמנה לסקירה קלינית | הצגה כשירות קליני או כהמשך טיפול |
| תוכניות זיכויי ענן | ארכיטקטורה, יחידות שימוש מדודות | פירוט השירותים שהזיכוי יכסה | התחייבות להיקף שימוש שלא נמדד |

---

## English

### Grant summary: Ezra Nafshit

**Applicant:** [LEGAL ENTITY NAME], [ENTITY TYPE AND REGISTRATION NUMBER]
**Contact:** [NAME, ROLE, E-MAIL, PHONE]
**Date:** [DATE] · **Amount requested:** [AMOUNT AND CURRENCY] · **Period:** [FROM – TO]

#### What we do

Ezra Nafshit (עזרה נפשית) is a free listening service run by an AI system. People can write or speak at any hour without signing up and without giving a name or phone number. The aim is modest: somewhere to turn in a moment of loneliness, stress, grief or worry, and an easy route to human services for anyone who needs them.

It is not therapy, not a medical service and not an emergency line. There is no human operator, nobody monitors conversations, and the system cannot summon help on a person's behalf. A fixed button in the site header leads to a help page listing human support services.

#### Where we are today

- Stage: [CLOSED PRIVATE TESTING / LIMITED PILOT / OTHER], since [DATE].
- Audience at this stage: adults in Israel. The help page is open to everyone.
- Languages: Hebrew. Arabic, Russian and English exist in the interface; Arabic and Russian are drafts awaiting native-speaker review.
- Professional reviews: [STATUS PER AREA: mental health, crisis prevention, social work, security, law. Write "pending" where no signed approval exists].

#### What the grant is for

[TWO TO FOUR MEASURABLE GOALS, EACH WITH A TARGET DATE. For example: complete clinical review of the risk-response texts; commission an external penetration test; run a pilot of [VOLUME] conversations a month for [PERIOD].]

#### Measurable use

| Measure | Value | Period | Source |
|---|---|---|---|
| Conversations started | [NUMBER / NOT YET AVAILABLE] | [PERIOD] | `/admin` |
| Listening minutes | [NUMBER / NOT YET AVAILABLE] | [PERIOD] | `/admin` |
| Split by language | [BREAKDOWN / NOT YET AVAILABLE] | [PERIOD] | `/admin/metric/session_started` |
| Split by channel (text / voice) | [BREAKDOWN / NOT YET AVAILABLE] | [PERIOD] | `/admin/metric/session_started` |
| Help page views and taps on contact options | [NUMBER / NOT YET AVAILABLE] | [PERIOD] | `/admin` |

Notes that must accompany the table: we count conversations and events, not people, so we have no figure for the number of users. A tap on a help link does not show that the person received help. Listening minutes are recorded only for conversations that were ended deliberately. Test data is marked separately and excluded.

#### Budget

| Line | Basis | Monthly amount | Notes |
|---|---|---|---|
| AI cost per minute | Measured cost from `/admin/finance`: [VALUE / NOT YET MEASURED] | — | Do not substitute an estimate |
| AI usage | [PLANNED MINUTES] × measured cost per minute | [AMOUNT] | |
| Hosting | [QUOTE / INVOICE] | [AMOUNT] | |
| Database | [QUOTE / INVOICE] | [AMOUNT] | |
| Cache and session coordination | [QUOTE / INVOICE] | [AMOUNT] | |
| Monitoring | [QUOTE / INVOICE] | [AMOUNT] | |
| Staffing | [ROLES AND FRACTION OF TIME] | [AMOUNT] | |
| Moderation and safety review | [SCOPE] | [AMOUNT] | |
| Legal | [QUOTE] | [AMOUNT] | |
| Clinical advice and review | [QUOTE] | [AMOUNT] | |
| Insurance | [QUOTE] | [AMOUNT] | |
| Support and enquiries | [SCOPE] | [AMOUNT] | |
| **Total** | | [AMOUNT] | |

#### Limitations you should know about

- This is AI. It can be wrong, miss distress or respond unsuitably. We built layers of protection; they are not perfect.
- The service does not replace therapy, professionals or emergency services.
- [STATUS OF PROFESSIONAL AND LEGAL REVIEWS. If not complete, say so plainly.]
- Capacity is limited by budget; we do not promise unlimited availability.
- We do not measure individual outcomes and cannot show that the service improved any particular person's situation.

#### Privacy

- Guest conversation content is not stored by us, neither as text nor as audio. The system has no conversation archive.
- To reply, text (and in voice conversations, audio) is processed by an external AI provider: [PROVIDER NAME, PROCESSING LOCATION AND RETENTION TERMS PER CONTRACT]. We do not promise absolute anonymity.
- No name, phone or e-mail is required. An optional account is identified only by a recovery code.
- Only hourly aggregate figures are kept, and small cells are hidden in reports.
- The site has no advertising, pixels or third-party tracking tools.
- Donors and sponsors receive no information about users, because none is collected.

#### Reporting to the funder

[REPORTING FREQUENCY]. Reports contain aggregate figures only, follow the impact report template, and include no information about individuals.

#### Adapt for audience

| Audience | Emphasise | Add | Avoid |
|---|---|---|---|
| Foundations | Mission fit, budget, governance, review status | Timeline and milestones | Promises about impact that was not measured |
| Municipalities | Access for residents, languages, signposting to local services | [VERIFIED LOCAL WELFARE SERVICES] | Any commitment to report on the municipality's residents; no such figure exists |
| Employers | A first place to turn outside working hours | A statement that there is no per-employer reporting | Any hint that the employer learns about employees |
| Universities | Availability for adult students, languages | Terms for research collaboration and ethics approval | Use of conversations for research; they are not stored |
| Health organisations | The service's boundaries, signposting to professionals | An invitation to clinical review | Presenting it as a clinical service or a continuation of care |
| Cloud credit programs | Architecture, metered usage units | Which services the credits would cover | Committing to usage volumes that were not measured |
