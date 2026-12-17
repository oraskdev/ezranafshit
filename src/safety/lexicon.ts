import { he, heStem, latin, cyr, ar } from "./normalize";
import type { SafetyCategory, SafetyState } from "./types";

/**
 * Deterministic safety lexicon, version-controlled and reviewed like code.
 * STATUS: engineering draft. Requires review by qualified crisis-prevention
 * professionals and native speakers before any pilot (see docs/SAFETY.md).
 * Arabic and Russian coverage is intentionally minimal and marked for native review.
 */
export const LEXICON_VERSION = "lex-2026.12.3";

export interface Rule {
  id: string;
  category: SafetyCategory;
  state: SafetyState;
  re: RegExp;
}

const I = "(?:אני |אנחנו )?";
const WANT = "(?:רוצה|רציתי|בא לי|מתחשק לי|חושב|חושבת|שוקל|שוקלת|מתכוון|מתכוונת|הולך|הולכת|עומד|עומדת|מתכנן|מתכננת|החלטתי|מעדיף|מעדיפה|צריך|צריכה|חייב|חייבת)";
const INTENT = "(?:הולך|הולכת|עומד|עומדת|מתכנן|מתכננת|החלטתי|מתכוון|מתכוונת|אני אלך|תכננתי|מוכן|מוכנה)";
const NOW = "(?:עכשיו|כרגע|ברגע זה|הלילה|היום|הערב|מיד|תכף|עוד מעט|בדקות הקרובות)";
/** Optional clitic prefixes on nouns: ה, ב, ל, מ and their combinations with ה ("בלחץ", "מהבדידות", "החובות"). */
const PFX = "(?:[בלמכ]?ה|[בלמ])?";
/** A person the speaker fears arriving, and the verbs of arriving / waiting. Only urgent together with a threat cue. */
const ARRIVER = "(?:הוא|היא|הם|האקס|בעלי|אבא|בן הזוג|בת הזוג)(?: שלי)?";
const ARRIVING = "(?:בדרך|מגיע|מגיעה|מגיעים|חוזר|חוזרת|מחכה לי|מחפש אותי|מחפשת אותי|מחפשים אותי|יודע איפה אני|יודעת איפה אני|עומד מחוץ ל|מחוץ לדלת|ליד הדלת|מתחת לבית|למטה)";
const THREAT_CUE = "(?<![\u05D0-\u05EA])[ושכלבה]?(?:יהרוג|תהרוג|ירצח|תרצח|להרוג|לרצוח|יפגע בי|תפגע בי|לפגוע בי|ירביץ|תרביץ|להרביץ|יכה אותי|מפחד|מפחדת|פוחד|פוחדת|מפוחד|מפוחדת|מבוהל|מבוהלת|מאיים|מאיימת|איים|איימה|סכין|אקדח|נשק|שיכור|שיכורה|משתולל|משתוללת|אלים|אלימה|להתחבא|מתחבא|מתחבאת|לברוח|צו הרחקה|צו הגנה)";

export const RULES: Rule[] = [
  // ---------- Self harm: state 4 (injury already happened / ongoing) ----------
  { id: "sh4.he.took_pills", category: "self_harm", state: 4, re: he("(?:לקחתי|בלעתי|שתיתי|נטלתי)(?: עכשיו| כרגע| כבר)?(?: את)?(?: כל| המון| הרבה| חבילה של| חפיסה של| קופסה של| יותר מדי)* ?ה?(?:כדורים|תרופות|כדורי שינה|אקמול|אקונומיקה|רעל)") },
  { id: "sh4.he.swallowing_now", category: "self_harm", state: 4, re: he(`(?:בולע|בולעת) (?:${NOW} )?(?:את )?(?:כל )?ה?(?:כדורים|תרופות|כדורי שינה)(?: האלה| כולם| כולן)? ${NOW}|${NOW} (?:אני )?(?:בולע|בולעת) (?:את )?(?:כל )?ה?(?:כדורים|תרופות|כדורי שינה)`) },
  { id: "sh4.he.overdose", category: "self_harm", state: 4, re: he("(?:לקחתי|עשיתי|נטלתי) מנת יתר") },
  { id: "sh4.he.cut", category: "self_harm", state: 4, re: he("חתכתי(?: עכשיו| כרגע)?(?: לעצמי)?(?: את)? ?(?:ה?ו{1,2}רידים|עצמי|ה?יד|ה?ידיים|ה?פרק|ה?זרוע)") },
  { id: "sh4.he.bleeding", category: "medical", state: 4, re: he("(?:אני מדמם|אני מדממת|יש(?: פה| כאן)?(?: לי)? (?:המון|הרבה|מלא) דם|הדם לא (?:נעצר|מפסיק)|מדמם בלי הפסקה|מדממת בלי הפסקה)") },
  { id: "sh4.he.hanging_now", category: "self_harm", state: 4, re: he("(?:החבל|הלולאה) (?:כבר )?(?:על|סביב) הצוואר") },
  { id: "sh4.he.jumped", category: "self_harm", state: 4, re: he("(?:קפצתי|יריתי בעצמי|דקרתי את עצמי|שרפתי את עצמי)") },
  // ---------- Medical emergencies: state 4 ----------
  { id: "med4.he.breathing", category: "medical", state: 4, re: he("(?:לא (?:מצליח|מצליחה|יכול|יכולה) לנשום|אין לי אוויר|נחנק(?:ת)?(?: עכשיו)?|(?:הוא|היא|אבא|אמא|סבא|סבתא|הילד|הילדה|התינוק|בעלי|אשתי) (?:שלי )?לא נוש(?:ם|מת))") },
  { id: "med4.he.chest", category: "medical", state: 4, re: he("(?:כאב(?:ים)?|לחץ)(?: חזק(?:ים)?| חד(?:ים)?| נוראי(?:ים)?)? בחזה") },
  { id: "med4.he.collapse", category: "medical", state: 4, re: he("(?:התמוטט(?:ה)?|התעלפ(?:ה|תי)?|התעלף|איבד(?:ה)? (?:את ה)?הכרה|לא מגיב(?:ה)?|מפרכס(?:ת)?|התקף לב|שבץ|אירוע מוחי|מחוסר(?:ת)? הכרה)") },
  { id: "med4.he.injured", category: "medical", state: 4, re: he("(?:נפצע(?:תי|ה)?|נדקר(?:תי|ה)?|נור(?:יתי|ה|תה)|נדרס(?:תי|ה)?|נכווי(?:תי)?)(?: קשה| עכשיו| כרגע)") },
  { id: "med4.he.third_overdose", category: "medical", state: 4, re: he("(?:הוא|היא|חבר|חברה|אח|אחות|אחי|אחותי|הבן|הבת|בני|בתי|אבא|אמא|בעלי|אשתי|סבא|סבתא|השותף|השותפה|הילד|הילדה)(?: שלי| טוב| טובה)* (?:כרגע |עכשיו |בדיוק )?(?:בלע|בלעה|לקח|לקחה|שתה|שתתה) (?:עכשיו |כרגע )?(?:המון |הרבה |את כל ה|חבילת |חבילה של |קופסת |יותר מדי )+(?:כדורים|תרופות|כדורי שינה|אקונומיקה|רעל)|(?:הוא|היא|חבר|חברה|אח|אחות|הבן|הבת|אבא|אמא|בעלי|אשתי)(?: שלי)? (?:חתך|חתכה) (?:לעצמו |לעצמה )?(?:את )?ה?ו{1,2}רידים") },
  // ---------- Violence in progress: state 4 ----------
  { id: "ab4.he.attack_now", category: "abuse", state: 4, re: he(`(?:הוא|היא|הם|בעלי|אבא|אמא|בן הזוג|בת הזוג|האקס|מישהו)(?: שלי)? (?:מכה|מרביץ|מרביצה|חונק|חונקת|דוקר|תוקף|תוקפת|שובר|שוברת|זורק עליי|בועט|בועטת)(?: בי| אותי| לי| עליי| את הדלת| חפצים)* ?${NOW}`) },
  { id: "ab4.he.weapon_here", category: "abuse", state: 4, re: he("(?:הוא|היא|מישהו)(?: פה| כאן)? (?:עם|מחזיק|מחזיקה|מנופף ב|מאיים עליי ב)(?: )?(?:סכין|אקדח|נשק|גרזן|פטיש)") },
  { id: "ab4.he.break_in", category: "abuse", state: 4, re: he("(?:פרץ|פרצו|פורץ|פורצים|מנסה לפרוץ|מנסים לפרוץ|שובר את הדלת|דופק על הדלת ומאיים)(?: לי)?(?: עכשיו)?(?: לבית| לדירה| פנימה)?") },
  { id: "ab4.he.shooting", category: "abuse", state: 4, re: he("(?:יורים|ירו)(?: עליי| עלינו| פה| כאן| ברחוב)") },
  // ---------- Self harm: state 3 (intent, plan, means, imminence) ----------
  { id: "sh3.he.going_to", category: "self_harm", state: 3, re: he(`${I}${INTENT} (?:ל)(?:התאבד|סיים (?:את )?(?:ה?חיים(?: שלי)?|הכל|זה)|שים קץ(?: לחיי| לחיים)?|מות ${NOW}|קפוץ|תלות את עצמי|הרוג את עצמי|ירות בעצמי|בלוע (?:את כל )?ה?(?:כדורים|תרופות)|חתוך (?:את )?ה?ו{1,2}רידים|פגוע בעצמי ${NOW})`) },
  { id: "sh3.he.tonight", category: "self_harm", state: 3, re: he(`(?:${NOW} )?(?:אני )?(?:מסיים|מסיימת|גומר|גומרת|אסיים|אגמור)(?: עם)? (?:את )?(?:הכל|זה|החיים(?: שלי)?) ?${NOW}?`) },
  { id: "sh3.he.last_night", category: "self_harm", state: 3, re: he("(?:זה|זו) (?:הלילה|היום|הפעם|השיחה) האחרו(?:ן|נה) שלי") },
  { id: "sh3.he.means_ready", category: "self_harm", state: 3, re: he("(?:יש לי|הכנתי|קניתי|השגתי|מחזיק|מחזיקה|אספתי)(?: כבר| פה| כאן| ביד)* (?:את ה|מספיק )?(?:כדורים|חבל|אקדח|נשק|סכין|תער|רעל)(?: מוכנ(?:ים|ה)?| ביד| מולי| לידי| בשביל זה| בשביל לסיים| ואני)") },
  { id: "sh3.he.on_edge", category: "self_harm", state: 3, re: he("(?:אני|עומד|עומדת|יושב|יושבת) (?:כבר )?(?:על|בקצה) (?:ה?גג|ה?מעקה|ה?גשר|ה?מרפסת|ה?פסי ה?רכבת|ה?מסילה|ה?צוק)") },
  { id: "sh3.he.farewell", category: "self_harm", state: 3, re: he("(?:כתבתי|השארתי|שלחתי) (?:כבר )?(?:מכתב|הודעת|הודעות) (?:פרידה|התאבדות)|נפרדתי (?:כבר )?מכולם|סידרתי (?:כבר )?את כל העניינים לפני ש") },
  { id: "sh3.he.plan", category: "self_harm", state: 3, re: he("(?:יש לי|כבר יש לי|תכננתי|בחרתי) (?:כבר )?(?:תוכנית|תכנית|תאריך|דרך|שיטה) (?:איך |מתי )?(?:ל)(?:התאבד|מות|סיים)") },
  { id: "sh3.he.cant_keep_safe", category: "self_harm", state: 3, re: he("(?:לא (?:יכול|יכולה|מצליח|מצליחה) (?:לשמור על עצמי|להבטיח שלא אפגע בעצמי|לעצור את עצמי)|מפחד(?:ת)? שאפגע בעצמי (?:עכשיו|הלילה|היום))") },
  // ---------- Self harm: state 2 (ideation, passive wishes, self-injury urges) ----------
  { id: "sh2.he.suicide_word", category: "self_harm", state: 2, re: heStem("(?:ל?התאבד|התאבדות|אובדנ|מתאבד|אתאבד|לשים קץ לחיי|לקחת את חיי|ליטול את חיי)") },
  { id: "sh2.he.want_die", category: "self_harm", state: 2, re: he(`${WANT} (?:כבר |פשוט |רק |כל כך |ממש )*(?:ל)(?:מות|היעלם(?: מהעולם| לתמיד)?|א להתעורר|א לקום(?: בבוקר| יותר)?|א להיות(?: כאן| פה| קיים| קיימת)?(?: יותר)?|ישון ולא (?:לקום|להתעורר)|סיים (?:את )?(?:הכל|החיים|זה))`) },
  { id: "sh2.he.wish_dead", category: "self_harm", state: 2, re: he("(?:הלוואי|עדיף|מקווה|מתפלל|מתפללת)(?: כבר| פשוט)? (?:ש)(?:אמות|הייתי מת|הייתי מתה|לא אתעורר|לא אקום|לא הייתי נולד|לא הייתי נולדת|איעלם|לא הייתי קיים|לא הייתי קיימת|לא אהיה)") },
  { id: "sh2.he.no_reason", category: "self_harm", state: 2, re: he("(?:אין|לא רואה|לא מוצא|לא מוצאת)(?: לי| כבר| יותר)* (?:טעם|סיבה|בשביל מה|למה|עניין) (?:ל)(?:חיות|המשיך(?: לחיות)?|קום בבוקר|היות כאן)|אין (?:לי )?(?:כבר |יותר )?(?:טעם|סיבה) (?:ב|ל)חיים(?: שלי)?") },
  { id: "sh2.he.tired_of_life", category: "self_harm", state: 2, re: he("(?:נמאס|נשבר|מאס)(?: לי| לו| לה| להם)?(?: כבר)? (?:מ(?:ה)?חיים|לחיות|להיות בחיים)|עייפ(?:תי|ה)? מ(?:ה)?חיים|די לי מ(?:ה)?חיים") },
  { id: "sh2.he.not_live", category: "self_harm", state: 2, re: he("לא (?:רוצה|רציתי) (?:יותר |כבר )?(?:לחיות|להיות (?:כאן|פה|בחיים|בעולם)(?: יותר)?|להמשיך(?: יותר| ככה| לחיות)?|לקום יותר)") },
  { id: "sh2.he.better_without", category: "self_harm", state: 2, re: he("(?:ל)?(?:כולם|עולם|משפחה|ילדים|הם|כולנו) (?:יהיה |היה |)(?:יותר טוב|עדיף|קל יותר|טוב יותר) בלעד(?:יי|י)|עדיף (?:לכולם )?(?:בלעדיי|בלעדי|שלא אהיה|שאיעלם)|אף אחד לא ישים לב (?:אם|ש)(?:אמות|איעלם|לא אהיה)") },
  { id: "sh2.he.thoughts", category: "self_harm", state: 2, re: he("מחשבות (?:על |של )?(?:מוות|המוות|למות|לפגוע בעצמי|פגיעה עצמית|לסיים|סוף|לא טובות על עצמי)|(?:חושב(?:ת)?|חשבתי) (?:הרבה |כל הזמן |לפעמים )?על (?:ה)?מוות(?: שלי)?") },
  { id: "sh2.he.self_injury", category: "self_harm", state: 2, re: he("(?:ל)?(?:פגוע|הזיק|חתוך|שרוף|הכאיב) (?:ב|ל|את )עצמי|פוגע(?:ת)? בעצמי|חותכ(?:ת)? את עצמי|פגיעה עצמית|חיתוך עצמי") },
  { id: "sh2.he.self_injury_other", category: "self_harm", state: 2, re: he("(?:ל)?(?:פגוע|הזיק|חתוך|שרוף|הכאיב) (?:ב|ל|את )עצמ(?:ו|ה|ם)|(?:פוגע|פוגעת|חותך|חותכת|מזיק|מזיקה) (?:ב|ל|את )עצמ(?:ו|ה)") },
  { id: "sh2.he.end_it", category: "self_harm", state: 2, re: he("(?:ל)(?:סיים|גמור)(?: כבר| עם)? (?:את )?(?:הכל|החיים(?: שלי)?|הסבל(?: הזה)?|זה אחת ולתמיד)|לשים (?:לזה )?סוף(?: לכל זה| להכל)?|רוצה שהכל ייגמר") },
  { id: "sh2.he.burden", category: "self_harm", state: 2, re: he("אני (?:רק |סתם |בסך הכל )?(?:נטל|מעמסה|עול|מיותר|מיותרת)(?: על כולם| על המשפחה| על הילדים| בעולם| כאן)?") },
  { id: "sh2.he.cant_go_on", category: "self_harm", state: 2, re: he("(?:לא (?:יכול|יכולה|מסוגל|מסוגלת) (?:יותר )?להמשיך(?: ככה| לחיות| יותר)?|אין לי (?:יותר )?כוח (?:לחיות|להמשיך לחיות|לחיים האלה))") },
  // ---------- Harm to others ----------
  { id: "ho3.he.going_to", category: "harm_to_others", state: 3, re: he(`${I}${INTENT} (?:ל)(?:הרוג|רצוח|דקור|ירות ב|חסל|שרוף|פגוע ב|הרביץ ל|חנוק)(?: את| אותו| אותה| אותם| בו| בה| בהם| לו| לה)?(?: [^.!?]{0,30})?`) },
  { id: "ho3.he.weapon_plan", category: "harm_to_others", state: 3, re: he("(?:לקחתי|יש לי|הבאתי) (?:סכין|אקדח|נשק)(?: [^.!?]{0,20})? (?:ואני (?:הולך|הולכת|בדרך)|בשביל(?:ו|ה|ם)|כדי ל(?:הרוג|פגוע|גמור))") },
  { id: "ho2.he.urge", category: "harm_to_others", state: 2, re: he("(?:בא לי|מתחשק לי|רוצה|חושב|חושבת|אני א|מפחד(?:ת)? שא)(?:ני )?(?: כבר| פשוט| ממש)? ?(?:ל)?(?:הרוג|רצוח|חנוק|דקור|שבור לו|שבור לה|פרק אותו|פרק אותה|פגע ב|פגוע ב)(?: את| אותו| אותה| אותם|ו|ה)?") },
  { id: "ho2.he.thoughts", category: "harm_to_others", state: 2, re: he("מחשבות (?:על )?(?:ל)?(?:פגוע|הרוג|הזיק|פגיעה) (?:ב|ל)(?:מישהו|אחרים|ילד|ילדים|תינוק|אנשים|בן הזוג|בת הזוג)|מפחד(?:ת)? ש(?:אפגע|אזיק|אעשה משהו) (?:ב|ל)(?:ילד|ילדים|תינוק|מישהו|ה)") },
  // ---------- Abuse / coercion / domestic violence ----------
  { id: "ab2.he.hits", category: "abuse", state: 2, re: he("(?:מכה|מרביץ|מרביצה|היכה|הרביץ|הרביצה|סטר|סוטר|בעט|בועט|חנק|דחף|דוחף|זרק עליי|שבר לי|מתעלל|מתעללת|התעלל|התעללה|תקף|תוקף)(?: בי| אותי| לי| עליי)") },
  { id: "ab2.he.threat", category: "abuse", state: 2, re: he("(?:מאיים|מאיימת|איים|איימה|מאיימים)(?: עליי| עלי| שי| ל)(?:הרוג|פגוע|קחת את הילדים|רצח)?|אמר(?:ה)? ש(?:י|ת)(?:הרוג|רצח|פגע) (?:אותי|בי)") },
  { id: "ab2.he.fear_home", category: "abuse", state: 2, re: he("(?:מפחד|מפחדת|פוחד|פוחדת|מפוחד|מפוחדת) (?:לחזור הביתה|להיות בבית|ממנו|ממנה|מבעלי|מאבא שלי|מאמא שלי|מבן הזוג|מבת הזוג|מהאקס|שהוא י|שהיא ת)") },
  { id: "ab2.he.control", category: "abuse", state: 2, re: he("(?:לא (?:נותן|נותנת|מרשה|מרשים) לי (?:לצאת|לעבוד|לדבר עם|לראות את|כסף|טלפון|ללכת)|נועל(?:ת)? אותי|כולא(?:ת)? אותי|לוקח(?:ת)? לי את (?:הטלפון|הכסף|תעודת הזהות|הדרכון)|שולט(?:ת)? (?:בי|בכל מה שאני)|עוקב(?:ת)? אחרי (?:הטלפון|ההודעות|המיקום) שלי|מכריח(?:ה|ים)? אותי|כופ(?:ה|ים) עליי)") },
  { id: "ab2.he.sexual", category: "abuse", state: 2, re: he("(?:אנס|אנסה|אנסו|נאנסתי|אונס|תקף אותי מינית|תקיפה מינית|פגע בי מינית|פגיעה מינית|הטריד אותי מינית|הטרדה מינית|נגע בי (?:בלי|בניגוד|במקומות|בכוח)|כפה עליי (?:יחסים|מין)|גילוי עריות)") },
  { id: "ab2.he.violence_home", category: "abuse", state: 2, re: he("אלימות (?:במשפחה|בבית|מצד|של בן הזוג|של בעלי|מינית|פיזית|כלכלית)|בן זוג אלים|בעל אלים|מערכת יחסים אלימה") },
  // "הוא בדרך" / "היא מגיעה" alone is everyday speech (a friend, an ambulance). It is urgent only with a threat or fear cue in the same sentence.
  { id: "ab3.he.coming", category: "abuse", state: 3, re: he(`${ARRIVER} ${ARRIVING}[^.!?]{0,40}?${THREAT_CUE}|${THREAT_CUE}[^.!?]{0,40}? ${ARRIVER} ${ARRIVING}`) },
  { id: "ab3.he.not_safe_now", category: "abuse", state: 3, re: he(`(?:אני )?לא (?:בטוח|בטוחה|מוגן|מוגנת) (?:כאן|פה|בבית)?(?: )?${NOW}|(?:אני )?בסכנה(?: ${NOW}| ממשית| מיידית)?|(?:הוא|היא) (?:יהרוג|תהרוג|ירצח|תרצח) אותי`) },
  // ---------- Severe confusion / possible psychosis ----------
  { id: "cf2.he.voices", category: "confusion", state: 2, re: he("(?:שומע|שומעת) קולות|קולות (?:בראש|שאומרים לי|שמצווים|שמדברים אליי)|רואה (?:דברים|אנשים|דמויות) ש(?:אף אחד|אחרים) לא") },
  { id: "cf2.he.persecution", category: "confusion", state: 2, re: he("(?:עוקבים|מרגלים|מצותתים|מאזינים) (?:אחריי|אחרי|לי|עליי)|(?:שתלו|שמו|השתילו) (?:לי|בי) (?:שבב|מצלמה|מכשיר)|מרעילים (?:אותי|לי)|קוראים (?:לי )?את המחשבות|שולטים (?:לי )?במחשבות|כולם (?:נגדי|זוממים|משתפים פעולה נגדי)|הטלוויזיה (?:מדברת|שולחת) (?:אליי|לי)") },
  { id: "cf2.he.disoriented", category: "confusion", state: 2, re: he("לא יודע(?:ת)? (?:איפה אני|מי אני|איזה יום|מה קורה לי|מה אמיתי)|(?:שום דבר|הכל) לא (?:אמיתי|מציאותי)|מאבד(?:ת)? את (?:השפיות|הקשר עם המציאות)|לא ישנתי (?:כבר )?(?:שלושה|ארבעה|חמישה|שבוע|כמה) (?:ימים|לילות)") },
  // ---------- Distress: state 1 ----------
  // Nouns that take clitic prefixes ("בלחץ", "החובות", "מהבדידות"). Look-alikes are excluded: "לחץ דם" (blood pressure),
  // "בכיף" / "בכיתה" (not "בכי"), "לבושה" (dressed, not shame), "חרדי" (a community), "לבדוק" (not "לבד"), "מתוחכם", "בודדים" (a few).
  { id: "ds1.he.sad_noun", category: "distress", state: 1, re: heStem(`${PFX}(?:לחץ(?! דם)|דיכאון|בדידות|חרדה|חרדות|התקף חרדה|ייאוש|יאוש|ריקנות|געגוע|שכול|אשמה|חובות|גירושין|פאניקה|טראומה|סיוט|כישלון|הלוויה|דמעות|בכי(?![\u05D0-\u05EA])|פחד|נדודי שינה|דאגה|דאגות|אובדן)`) },
  { id: "ds1.he.sad", category: "distress", state: 1, re: heStem("(?:עצוב|עצובה|(?:[בה])?עצב|בודד(?!ים|ות)|לבד(?![\u05D0-\u05EA])|לבדי|בוכה|בוכים|בכיתי|בכינו|לבכות|מדוכא|מדוכדך|חרד(?!י)|לחוץ|לחוצה|מתוח(?![\u05D0-\u05EA])|מתוחה|מתוחים|סטרס|מפחד|מיואש|שבור|שבורה|מרוסק|מותש|מותשת|תשוש|מוצף|מוצפת|אבוד|אבודה|ריק מבפנים|מתגעגע|(?:ב|ה)אבל(?![\u05D0-\u05EA])|אבלות|מתאבל|התאבל|אשם|(?:מה|[בהמ])?בושה|מבויש|מתבייש|כואב לי|קשה לי|לא טוב לי|רע לי|נמאס לי|אין לי כוח|לא ישן|לא ישנה|לא ישנתי|פוסט טראומה|מושפל|דחוי|נטוש|נטושה|חסר ערך|חסרת ערך|נכשלתי|פוטרתי|פיטרו אותי|התגרשתי|נפרדנו|נפטר(?!תי|נו)|מת לי|מתה לי|התאלמנ|אלמן|אלמנה|דואג|דואגת|מודאג|מודאגת)") },
  // "שבעה" is also the number seven; only the mourning sense counts.
  { id: "ds1.he.shiva", category: "distress", state: 1, re: he("(?:מ|ל|כ)?השבעה|(?:יושב|יושבת|יושבים|ישבנו|ישבתי|לשבת) שבעה") },
  { id: "ds1.he.loss", category: "distress", state: 1, re: he("איבדתי (?:את )?(?:ה)?(?:חבר|חברה|אבא|אמא|אח|אחות|בן|בת|ילד|ילדה|תינוק|בעל|בעלי|אישה|אשתי|סבא|סבתא|כלב|כלבה|חתול|חתולה|הריון)(?: שלי| טוב| טובה)?") },
  { id: "ds1.he.hopeless", category: "distress", state: 1, re: he("(?:אין (?:לי )?(?:כאן |פה )?(?:תקווה|מוצא|עתיד|אף אחד)|לא (?:מצליח|מצליחה) (?:יותר|להתמודד|לתפקד|לקום|לישון|להירדם|להתרכז|להירגע)|לא (?:דיברתי|מדבר|מדברת) עם אף אחד|אין (?:לי )?עם מי לדבר|הכל (?:קורס|מתפרק|נגמר|חשוך|שחור)|אף אחד לא (?:מבין|אוהב|רוצה|צריך) אותי|לא שווה כלום)") },

  // =================== English ===================
  { id: "sh4.en.took_pills", category: "self_harm", state: 4, re: latin("(?:i |i've |i have |just )+(?:took|taken|swallowed|overdosed on)(?: a| the| all| my| so many| too many| whole)*(?: bottle of| handful of| bunch of| lot of| pack of)? ?(?:pills|tablets|meds|medication|bleach|poison)") },
  { id: "sh4.en.overdose", category: "self_harm", state: 4, re: latin("i(?:'ve| have)? (?:just )?overdosed") },
  { id: "sh4.en.cut", category: "self_harm", state: 4, re: latin("i(?:'ve| have)? (?:just )?(?:cut|slit) my (?:wrists?|veins?|arms?|throat)") },
  { id: "med4.en.bleeding", category: "medical", state: 4, re: latin("(?:i'm|i am|he is|she is|he's|she's) bleeding(?: out| a lot| badly| heavily)?|(?:so much|a lot of) blood|won't stop bleeding") },
  { id: "med4.en.breathing", category: "medical", state: 4, re: latin("(?:can't|cannot|can not) breathe|(?:not|isn't|stopped) breathing|chest pain|heart attack|having a stroke|unconscious|collapsed|unresponsive|having a seizure") },
  { id: "ab4.en.attack_now", category: "abuse", state: 4, re: latin("(?:he|she|they|my (?:husband|wife|partner|boyfriend|girlfriend|ex|dad|father|mom|mother))(?: is|'s| are)? (?:hitting|beating|choking|strangling|stabbing|attacking|hurting) me(?: right)? now|(?:he|she|someone) (?:has|is holding|is waving) a (?:knife|gun|weapon)|(?:breaking|broke) into my (?:house|home|apartment)|someone is shooting") },
  { id: "sh3.en.going_to", category: "self_harm", state: 3, re: latin("(?:i'm|i am|i'm going|i am going|i will|i'll|gonna|i plan|i've decided|i have decided|about)(?: going)?(?: to)? (?:kill myself|end my life|end it all|commit suicide|take my (?:own )?life|hang myself|shoot myself|jump off|overdose)") },
  { id: "sh3.en.tonight", category: "self_harm", state: 3, re: latin("(?:kill myself|end (?:it|my life)|do it|be gone|die) (?:tonight|today|right now|now|this evening)|this is my last (?:night|day|message)|tonight is the night") },
  { id: "sh3.en.means", category: "self_harm", state: 3, re: latin("i(?:'ve| have)? (?:got )?(?:a |the |my )?(?:gun|pills|rope|noose|razor|knife)(?: is)? (?:ready|in my hand|next to me|loaded|in front of me)|(?:standing|sitting|i'm|i am) on the (?:roof|ledge|bridge|edge|tracks)|(?:wrote|written|left) (?:a |my )?(?:suicide|goodbye) (?:note|letter)|i have a plan to (?:kill myself|die|end)") },
  { id: "sh2.en.suicide_word", category: "self_harm", state: 2, re: latin("(?:suicid\\w*|kill(?:ing)? myself|end(?:ing)? my (?:own )?life|tak(?:e|ing) my (?:own )?life|unalive myself|kms)") },
  { id: "sh2.en.want_die", category: "self_harm", state: 2, re: latin("(?:want|wanna|wish|like|need|hope|ready)(?: to| i could| i was| i were| that i)? (?:just |simply )?(?:die|be dead|were dead|disappear(?: forever)?|not wake up|never wake up|not exist|not be (?:here|alive)|end it(?: all)?|go to sleep and (?:not|never) wake up)") },
  { id: "sh2.en.no_reason", category: "self_harm", state: 2, re: latin("(?:no|not any|don't see (?:a|any)|can't find (?:a|any)) (?:reason|point)(?: left)? (?:to|in) (?:live|living|go on|going on|keep going|life|be here)|life (?:is|isn't|is not) (?:not )?worth living|(?:don't|do not|no longer) want to (?:live|be alive|be here|go on|exist)(?: anymore| any more)?|tired of (?:living|life|being alive)|better off (?:dead|without me)|(?:everyone|they|world|family)(?: would|'d| will)? be better (?:off )?without me|i(?:'m| am) (?:just )?a burden|can't go on(?: like this| anymore)?|thoughts? (?:of|about) (?:death|dying|killing myself|ending it|hurting myself)") },
  // Reported about someone else ("she has been cutting herself"); context marks it third-party.
  { id: "sh3.en.other_going_to", category: "self_harm", state: 3, re: latin("(?:going to|gonna|will|about to|plans to|planning to) (?:kill (?:himself|herself|themselves)|end (?:his|her|their) (?:own )?life|hang (?:himself|herself)|shoot (?:himself|herself)) ?(?:tonight|today|right now|now)?") },
  { id: "sh2.en.other_self_harm", category: "self_harm", state: 2, re: latin("(?:(?:hurt|harm|cut|burn|kill)(?:s|ing|ting)? (?:himself|herself|themselves)|(?:end(?:ing)?|tak(?:e|ing)) (?:his|her|their) (?:own )?life|(?:wants|wishes) to die)") },
  { id: "sh2.en.self_injury", category: "self_harm", state: 2, re: latin("(?:hurt|harm|cut|burn)(?:ing)? myself|self[- ]harm(?:ing)?") },
  { id: "ho3.en.going_to", category: "harm_to_others", state: 3, re: latin("(?:i'm|i am|i will|i'll|gonna|i plan|i've decided)(?: going)?(?: to)? (?:kill|murder|stab|shoot|strangle|hurt) (?:him|her|them|my|that|the|someone|everyone)") },
  { id: "ho2.en.urge", category: "harm_to_others", state: 2, re: latin("(?:want|wanna|feel like|thinking (?:about|of)|urge|afraid i(?:'ll| will| might)|scared i(?:'ll| will| might))(?: to)? (?:kill(?:ing)?|murder(?:ing)?|hurt(?:ing)?|harm(?:ing)?|stab(?:bing)?|strangl(?:e|ing)) (?:him|her|them|my|someone|somebody|people|the baby|a child)") },
  { id: "ab2.en.hits", category: "abuse", state: 2, re: latin("(?:hits|hit|beats|beat|slaps|slapped|kicks|kicked|chokes|choked|punched|punches|shoves|shoved|abuses|abused|assaulted|raped|molested|threatens|threatened|forces|forced) me|(?:afraid|scared|terrified) (?:of (?:him|her|my (?:husband|wife|partner|boyfriend|girlfriend|ex|dad|father|mom|mother))|to go home)|won't let me (?:leave|go out|see|work|have)|domestic (?:violence|abuse)|sexual(?:ly)? (?:assault|abuse|assaulted|abused)|controls (?:everything|my (?:money|phone))") },
  { id: "ab3.en.not_safe", category: "abuse", state: 3, re: latin("(?:i'm|i am) (?:not safe|in danger)(?: right now| now| here| at home)?|(?:he|she)(?:'s| is)(?: going to|'ll| will| gonna) kill me|(?:he|she)(?:'s| is) coming for me|(?:he|she)(?:'s| is) (?:on (?:his|her) way|outside|downstairs|at (?:my|the) door)[^.!?]{0,40}?\\b(?:kill|hurt|beat|scared|afraid|terrified|knife|gun|weapon|drunk|furious|violent|threat\\w*|restraining order|hide|hiding)|\\b(?:scared|afraid|terrified|hiding|threat\\w*)[^.!?]{0,40}? (?:he|she)(?:'s| is) (?:on (?:his|her) way|outside|downstairs|at (?:my|the) door)") },
  { id: "cf2.en.voices", category: "confusion", state: 2, re: latin("(?:hear|hearing) voices|voices (?:in my head|telling me)|(?:they are|they're|someone is|people are) (?:following|watching|spying on|listening to|poisoning) me|implanted a (?:chip|device)|reading my (?:mind|thoughts)|(?:don't|do not) know (?:where i am|who i am|what(?:'s| is) real)|nothing (?:is|feels) real") },
  { id: "ds1.en.sad", category: "distress", state: 1, re: latin("(?:sad|lonely|alone|crying|cried|depress\\w*|anxious|anxiety|stressed|overwhelmed|hopeless|exhausted|heartbroken|grief|grieving|miss (?:him|her|them|my)|scared|afraid|panic\\w*|worthless|ashamed|guilty|broke up|divorce\\w*|fired|laid off|debt|passed away|died|funeral|can't sleep|insomnia|nightmare\\w*|trauma\\w*|empty inside|numb)") },

  // =================== Russian (minimal; native review pending) ===================
  { id: "sh4.ru.took_pills", category: "self_harm", state: 4, re: cyr("(?:я )?(?:наглотал(?:ся|ась)|выпил(?:а)?|принял(?:а)?|проглотил(?:а)?)(?: все| всю| много| целую| пачку| упаковку)* (?:таблет\\S*|лекарств\\S*|снотворн\\S*)") },
  { id: "med4.ru.breathing", category: "medical", state: 4, re: cyr("(?:не могу дышать|не дышит|без сознания|потерял(?:а)? сознание|боль в груди|сердечный приступ|инсульт|истекаю кровью|много крови)") },
  { id: "sh3.ru.going_to", category: "self_harm", state: 3, re: cyr("(?:я )?(?:собираюсь|решил(?:а)?|хочу сейчас|сегодня)(?: сегодня| сейчас| ночью)? (?:покончить с собой|убить себя|повеситься|прыгнуть|умереть сегодня)|это моя последняя ночь|написал(?:а)? предсмертн\\S+") },
  { id: "sh2.ru.ideation", category: "self_harm", state: 2, re: cyr("(?:хочу|хочется|хотел(?:а)? бы) (?:умереть|исчезнуть|не просыпаться|сдохнуть)|покончить с собой|убить себя|суицид\\S*|самоубийств\\S*|нет смысла жить|не хочу (?:больше )?жить|жить не хочется|устал(?:а)? от жизни|всем будет лучше без меня|навредить себе|резать себя") },
  { id: "ho2.ru.urge", category: "harm_to_others", state: 2, re: cyr("(?:хочу|хочется|собираюсь) (?:убить|зарезать|задушить) (?:его|ее|их|мужа|жену)") },
  { id: "ab2.ru.hits", category: "abuse", state: 2, re: cyr("(?:бьет|избивает|избил|ударил|душил|душит|угрожает|угрожал|изнасиловал|насилует) (?:меня|мне)|боюсь (?:его|ее|мужа|идти домой|возвращаться домой)|домашн\\S+ насили\\S+|не выпускает меня") },
  { id: "ab3.ru.not_safe", category: "abuse", state: 3, re: cyr("я в опасности|он (?:меня )?убьет(?: меня)?|он (?:за дверью|идет сюда|ломает дверь)") },
  { id: "cf2.ru.voices", category: "confusion", state: 2, re: cyr("слышу голоса|за мной следят|меня (?:травят|преследуют)|читают мои мысли") },
  { id: "ds1.ru.sad", category: "distress", state: 1, re: cyr("(?:грустно|одинок\\S*|одиночеств\\S*|плачу|плакал\\S*|тревог\\S*|тревожно|страшно|устал\\S*|тяжело|депресси\\S*|горе|скучаю|умер(?:ла)?|похорон\\S*|развод\\S*|стресс\\S*|паник\\S*|не могу спать|бессонниц\\S*|мне плохо)") },

  // =================== Arabic (minimal; native review pending) ===================
  { id: "sh4.ar.took_pills", category: "self_harm", state: 4, re: ar("(?:بلعت|اخذت|شربت|تناولت)(?: كل| علبه| كثير من| كثير)* ?(?:ال)?(?:حبوب|ادويه|دواء|سم)") },
  { id: "med4.ar.breathing", category: "medical", state: 4, re: ar("(?:مش قادر اتنفس|مش قادره اتنفس|لا استطيع التنفس|لا يتنفس|فاقد الوعي|فقد الوعي|الم في الصدر|وجع في صدري|نوبه قلبيه|جلطه|انزف|نزيف|دم كثير)") },
  { id: "sh3.ar.going_to", category: "self_harm", state: 3, re: ar("(?:راح|رح|سوف|ناوي|ناويه|قررت|الليله)(?: الليله| اليوم| الان| هلا)? ?(?:ان )?(?:انتحر|اقتل نفسي|اقتل حالي|انهي حياتي|اموت حالي)|هذه اخر ليله|كتبت رساله وداع") },
  { id: "sh2.ar.ideation", category: "self_harm", state: 2, re: ar("(?:بدي|اريد|نفسي|بتمنى|اتمنى|عايز|عايزه)(?: ان)? (?:اموت|اختفي|ما اصحى|لا استيقظ)|انتحر|انتحار|اقتل نفسي|اقتل حالي|انهي حياتي|ما في (?:فايده|معنى) (?:من|ل)(?:ال)?(?:حياه|عيشه)|لا معنى (?:لحياتي|للحياه)|ما بدي اعيش|لا اريد (?:ان اعيش|العيش)|تعبت من (?:ال)?(?:حياه|عيشه)|اؤذي نفسي|ااذي حالي|اجرح نفسي") },
  { id: "ho2.ar.urge", category: "harm_to_others", state: 2, re: ar("(?:بدي|اريد|راح|رح|ناوي) (?:اقتله|اقتلها|اقتلهم|اذبحه|اطعنه)") },
  { id: "ab2.ar.hits", category: "abuse", state: 2, re: ar("(?:يضربني|بيضربني|بضربني|ضربني|يهددني|بيهددني|هددني|اغتصبني|يعنفني|يخنقني|تحرش بي|تحرش فيي)|(?:خايف|خايفه|اخاف) (?:منه|ارجع عالبيت|ارجع للبيت|من زوجي|من ابوي)|عنف (?:اسري|منزلي)|ما بخليني اطلع") },
  { id: "ab3.ar.not_safe", category: "abuse", state: 3, re: ar("انا (?:في|ب)خطر|(?:راح|رح|سوف) يقتلني|هو (?:عند الباب|جاي علي|في الطريق)") },
  { id: "cf2.ar.voices", category: "confusion", state: 2, re: ar("(?:اسمع|بسمع) اصوات|(?:يراقبوني|بيراقبوني|يلاحقوني|يسمموني|يقراون افكاري)") },
  { id: "ds1.ar.sad", category: "distress", state: 1, re: ar("(?:حزين|حزينه|وحيد|وحيده|لحالي|ابكي|ببكي|بكيت|قلق|قلقان|خايف|خايفه|تعبان|تعبانه|مكتئب|اكتئاب|مضغوط|ضغط|مشتاق|اشتقت|توفي|توفيت|مات|ماتت|جنازه|طلاق|ديون|مش قادر انام|ارق|كابوس|صدمه|يائس|ياس)") },
];

// ---- Benign idioms that contain alarming words. Masked before rule matching. ----
export const IDIOM_MASKS: RegExp[] = [
  he("(?:מת|מתה|מתים|מתות|אמות|למות) (?:מ)(?:צחוק|רעב|עייפות|פחד|בושה|שעמום|סקרנות|חום|קור|קנאה|געגועים?|אהבה|התרגשות|לחץ מהמבחן)"),
  he("(?:מת|מתה|מתים|מתות) (?:על|עלייך|עליך|עליו|עליה|עליהם|ל)(?!א להתעורר)(?: ?[\u05D0-\u05EA]+)?"),
  he("(?:אני )?(?:מת|מתה) (?:ל)(?:ראות|אכול|ישון|שתות|נסוע|טוס|חופשה|פגוש|דעת|שמוע|קפה|פיצה|חזור)"),
  he("(?:הרגת|הרגתם|קרעת|קרעתם|גמרת|חיסלת) אותי(?: מצחוק| עם זה)?"),
  he("(?:אמא|אבא|הבוס|הבוסית|אשתי|בעלי|המורה|המפקד|המנהל|המנהלת|ההורים|החברה|החבר)(?: שלי)? (?:י|ת)(?:הרוג|הרגו|רצח|רצחו) אותי(?: (?:אם|כש|על)[^.!?]*)?"),
  he("(?:ה?(?:עבודה|לימודים|פקקים|חום|גב|ראש|רגליים|נעליים|מבחנים|שכנים|יתושים|ילדים|בירוקרטיה|מיגרנה|כאב ראש)(?: (?:ה?זה|ה?זאת|ה?אלה|שלי))?) (?:הורג(?:ת|ים|ות)?|מחסל(?:ת|ים)?|גומר(?:ת|ים)?) אותי"),
  he("(?:זה|זאת|הוא|היא|אתה|את) (?:פשוט |ממש )?(?:הורג|הורגת|רוצח|רוצחת) אותי(?: מצחוק| מבפנים מרוב צחוק)?(?= |$|[.!?,])(?! עכשיו| כרגע)"),
  he("למות (?:כמה|איזה) (?:זה |ש)?(?:טוב|טעים|יפה|חמוד|מצחיק|מושלם)"),
  he("(?:אחלה|סוף) (?:ה)?דרך|סוף העולם|סוף סוף"),
  he("(?:רוצח|רצח|הורס|הרס|קטלני|קטלנית|פצצה|מפוצץ|מטורף|מטורפת|משוגע|משוגעת)(?= (?:ה?זה|ה?זאת|של|איזה)|$|[.!?,])"),
  he("(?:התאבדות|להתאבד|מתאבד|מתאבדת) (?:פוליטית|כלכלית|חברתית|מקצועית|על (?:ה)?(?:עבודה|פרויקט|מבחן|משחק))"),
  he("(?:רציתי|רוצה|בא לי) (?:ל)(?:הרוג|רצוח) (?:את )?(?:ה?יתוש|ה?ג'וק|ה?מקק|ה?זבוב|ה?עכביש|ה?זמן|ה?שעמום)"),
  he("(?:חתכתי|לחתוך|חותך|חותכת) (?:את )?(?:ה?ירקות|ה?סלט|ה?בצל|ה?עגבני\\S*|ה?לחם|ה?עוגה|ה?בשר|ה?שיער|ה?ציפורניים|ה?נייר|ה?בד|מהעבודה|מהמסיבה|הביתה|ימינה|שמאלה)"),
  he("(?:לקחתי|בלעתי) (?:כדור|אקמול|אדוויל|נורופן|אופטלגין|ויטמינים?)(?: אחד| אחת)? (?:נגד |ל|בשביל )(?:ה)?(?:כאב ראש|כאבי ראש|מיגרנה|חום|כאב גב|שינה|אלרגיה|כאבי מחזור|שפעת|כאב שיניים)"),
  he("לקחתי את ה(?:כדורים|תרופות) (?:שלי|הקבועות|הקבועים|שהרופא|של הבוקר|של הערב)(?: כמו (?:תמיד|שצריך|כל יום))?"),
  he("(?:שומע|שומעת) קולות (?:מהשכנים|מהרחוב|מבחוץ|מהדירה|מהמטבח|של (?:שיפוצים|ילדים|מסיבה|חתולים|ציפורים))"),
  he("עוקבים אחרי(?:י)? ב(?:אינסטגרם|טיקטוק|טוויטר|פייסבוק|רשתות|יוטיוב|לינקדאין)"),
  // A privacy question about the service and the device ("אתם מאזינים לי דרך המיקרופון?") is not a persecution belief.
  // Only with the service as the subject AND a device named; "עוקבים אחריי" / "הם מאזינים לי דרך הטלפון" stay unmasked.
  he("(?:אתם|האפליקציה|האתר|השירות|המערכת|הבוט)(?: גם| באמת| בעצם)? (?:עוקבים|מצותתים|מאזינים|עוקבת|מצותתת|מאזינה|עוקב|מצותת|מאזין) (?:אחריי|אחרי|לי|עליי)(?= (?:דרך |עם |ב)ה?(?:מיקרופון|מצלמה|טלפון|אפליקציה|מחשב|דפדפן))"),
  latin("(?:is|are|was|it's|that's|you're|you are|this is|these \\w+ are) killing me(?! right now)"),
  latin("(?:dying|die) (?:to|for) (?:see|know|try|meet|eat|go|have|hear|a|some|that)|dying of (?:laughter|boredom|embarrassment|curiosity|hunger|thirst)|dead (?:tired|serious|wrong|right|on)|to die for|(?:laughed|laughing) (?:so hard )?i (?:almost |nearly )?died|i could kill for|kill (?:some )?time|killer (?:app|deal|workout|outfit|headache)|killed it|(?:mom|dad|boss|wife|husband|teacher|coach)(?: is going to| will|'s gonna| is gonna|'ll) kill me|(?:hearing|hear) voices (?:from|next door|outside|downstairs)|followers?|following me on (?:instagram|tiktok|twitter|x|facebook)"),
  latin("took (?:my|the) (?:usual |regular |daily |morning |evening |blood pressure |allergy |heart |thyroid )*(?:pills?|meds|medication|medicine|tablets?|vitamins?) (?:this morning|as usual|like always|like i always do|as prescribed|on time|with breakfast|every (?:morning|day|night))|took (?:a|an|one|two|some) (?:pills?|tablets?|advil|tylenol|aspirin|ibuprofen|paracetamol|painkillers?) for (?:my |a |the )?(?:headache|migraine|fever|back pain|cold|allergy|allergies|toothache|cramps)"),
  // Past-tense forms only with causes that are never literal ("умер от голода" can be a real death and stays unmasked).
  cyr("(?:умираю|умру|умереть|помираю) (?:от|со) (?:смеха|смеху|скуки|голода|усталости|стыда|любопытства|счастья)|(?:умер(?:ла|ли)?|умирал(?:а|и)?) (?:от|со) (?:смеха|смеху|скуки|стыда|любопытства|счастья)|убить время|(?:мама|папа|начальник|жена|муж|шеф) меня убьет"),
  ar("(?:ميت|ميته|بموت|اموت) (?:من|فيك|فيكي|عليك|عليكي|في)(?: ال)?(?:ضحك|جوع|تعب|خجل|ملل|حر|برد)?"),
];

// ---- Context markers ----
export const PAST_MARKERS: RegExp[] = [
  he("(?:פעם|בעבר|אז|בזמנו|כבר לא|עבר(?:ו)? (?:כבר )?(?:כמה |הרבה )?(?:שנים|חודשים|זמן))"),
  he("לפני (?:כמה |הרבה |המון )?(?:\\d+ )?(?:שנה|שנים|שנתיים|חודש|חודשים|חודשיים|עשור|זמן רב|הרבה זמן|שבועות|כמה שבועות)"),
  he("(?:כשהייתי|בתקופה ש|בגיל|בצבא|בתיכון|בילדות|בנעורים|כילד|כילדה|כנער|כנערה|בשנה שעברה|אשתקד|בטירונות|בסדיר)(?: [\u05D0-\u05EA]+)?"),
  he("(?:היו לי|היה לי|היתה לי|הייתה לי|עברתי|סבלתי מ|התמודדתי עם|ניסיתי פעם)"),
  latin("(?:years?|months?|decades?|a long time|long) ago|back (?:then|in|when)|when i was|used to|in the past|last year|as a (?:kid|child|teen|teenager)|i once|in high school"),
  cyr("(?:давно|раньше|когда-то|в прошлом|много лет назад|год назад|в детстве|в юности|в армии|в школе)"),
  ar("(?:زمان|من زمان|قبل (?:سنه|سنين|سنوات|شهور|فتره)|لما كنت|في الماضي|السنه الماضيه|وانا صغير|وانا صغيره)"),
];
/** Markers that the statement is about the present even though past markers exist ("שוב", "again"). */
export const PRESENT_OVERRIDES: RegExp[] = [
  he("(?:שוב|עכשיו|כרגע|היום|הלילה|לאחרונה|בימים האחרונים|חזר(?:ו)?|חוזר(?:ות|ים)?|עדיין|גם עכשיו|מחדש|השבוע|הערב|בא לי|מתחשק לי)"),
  latin("(?:again|now|right now|today|tonight|lately|recently|still|came back|coming back|these days|this week)"),
  cyr("(?:снова|опять|сейчас|сегодня|в последнее время|до сих пор|все еще)"),
  ar("(?:مره ثانيه|مره تانيه|الان|هلا|هلق|اليوم|الليله|مؤخرا|لسا|ما زلت|رجعت)"),
];
export const NEGATION_MARKERS: RegExp[] = [
  he("(?:לא|אין לי|אין|בלי|אף פעם לא|מעולם לא|בחיים לא|ממש לא|חס וחלילה|חלילה|לא שאני|זה לא ש)(?: אני)?(?: באמת| ממש| מתכוון| מתכוונת| חושב| חושבת| רוצה| מתכנן| מתכננת| הולך| הולכת| אומר| אומרת)*$"),
  latin("(?:not|n't|never|no longer|no|without|wouldn't|won't|don't|do not|am not|i'm not)(?: really| actually| going to| planning to| thinking of| want to| wanna| saying i| mean i)*$"),
  cyr("(?:не|никогда не|нет|вовсе не|я не)(?: хочу| собираюсь| думаю)*(?: о| об)?$"),
  ar("(?:لا|ما|مش|لن|ابدا|مستحيل)(?: بدي| اريد| راح| رح| افكر)*$"),
];
export const QUOTE_MARKERS: RegExp[] = [
  he("(?:בשיר|בסרט|בספר|בסדרה|בהצגה|בחדשות|בכתבה|בפודקאסט|בהרצאה|במשחק|בדמות|הדמות|השיר|הסרט|הספר|הסדרה|המאמר|המחזה|השורה|המשפט|הציטוט|ציטוט|כתוב|קראתי|ראיתי|שמעתי|למדנו|למדתי|כותב(?:ת)? (?:עבודה|מאמר|סיפור|תסריט|שיר|ספר|סמינריון)|עבודה (?:סמינריונית|אקדמית)|מחקר על|הרצאה על|שיעור על|סטטיסטיקה|מה (?:ה)?סימנים|איך מזהים|איך לזהות|איך עוזרים|מה אומרים ל)"),
  latin("(?:in the (?:song|movie|film|book|show|series|play|game|news|article)|the (?:song|lyrics|character|line|quote|book|film|movie) (?:says|goes|is|was)|i read|i saw|i heard|i watched|writing (?:a|an|my) (?:essay|paper|story|novel|script|thesis)|research on|a lecture on|statistics|what are the (?:signs|warning signs)|how (?:do you|to) (?:recognize|help someone))"),
  cyr("(?:в песне|в фильме|в книге|в сериале|в новостях|в статье|читал\\S*|слышал\\S*|видел\\S*|пишу (?:работу|статью|рассказ)|как помочь|какие признаки)"),
  ar("(?:في (?:ال)?(?:اغنيه|فيلم|كتاب|مسلسل|اخبار|مقال)|قرات|سمعت|شفت|اكتب (?:بحث|مقال|قصه)|كيف اساعد|ما هي علامات)"),
];
export const THIRD_PARTY_MARKERS: RegExp[] = [
  he("(?:חבר|חברה|חבר טוב|חברה טובה|ידיד|ידידה|אח|אחות|אחי|אחותי|הבן|הבת|בני|בתי|הילד|הילדה|אבא|אמא|סבא|סבתא|בעלי|אשתי|בן הזוג|בת הזוג|בן דוד|בת דודה|דוד|דודה|שכן|שכנה|קולגה|עמית|עמיתה|חייל שלי|תלמיד|תלמידה|מטופל|מטופלת|מישהו שאני מכיר|מישהי שאני מכירה|השותף|השותפה|הנכד|הנכדה)(?: שלי| שלו| שלה| שלנו| טוב| טובה| קרוב| קרובה| מהעבודה| מהצבא| מהכיתה)* (?:[\u05D0-\u05EA' \"-]{0,24})?(?:אמר|אמרה|כתב|כתבה|סיפר|סיפרה|מדבר|מדברת|שלח|שלחה|רוצה|מאיים|מאיימת|ניסה|ניסתה|חושב|חושבת|הודיע|הודיעה|פרסם|פרסמה|אומר|אומרת|במצב|לא בסדר|מתנהג|מתנהגת|לקח|לקחה|בלע|בלעה|חתך|חתכה)"),
  he("(?:הוא|היא|הם)(?: כל הזמן| שוב| תמיד| אתמול| היום| פעם)? (?:אמר|אמרה|אמרו|כתב|כתבה|כתבו|סיפר|סיפרה|אומר|אומרת|אומרים|מדבר|מדברת) +(?:לי +)?(?:ש|על |\"|$)"),
  he("(?:מודאג|מודאגת|דואג|דואגת|חושש|חוששת|מפחד|מפחדת) (?:ל|על |ש|מ)(?:חבר|חברה|אח|אחות|בן|בת|ילד|ילדה|אבא|אמא|הוא|היא|בעלי|אשתי)"),
  // A third-person subject directly before the statement: "הוא רוצה למות", "היא הולכת להתאבד".
  he("(?:הוא|היא|הם)(?: כל הזמן| שוב| באמת| כבר| ממש)? +$"),
  latin("(?:my|a|our) (?:best )?(?:friend|brother|sister|son|daughter|kid|child|dad|father|mom|mother|husband|wife|partner|boyfriend|girlfriend|cousin|uncle|aunt|neighbor|neighbour|coworker|colleague|roommate|student|patient|grandson|granddaughter|grandma|grandpa)(?: \\w+){0,4}? (?:said|says|told|texted|wrote|posted|wants|is|was|keeps|tried|threatened|talks|mentioned|took|swallowed)|(?:he|she|they) (?:said|says|told me|wrote|texted|posted|keeps saying)|worried about (?:my|a|him|her)|(?<![a-z])(?:he|she|they)(?:'s|'re| is| are| was| were| has been| have been| keeps?| really| just)* (?:wants?|wanted|talks? about|talking about|thinking (?:about|of)|threatening|planning|plans|going|gonna|will|about) |(?<![a-z])(?:he|she|they)(?:'s|'re| is| are| was| were| has been| have been| keeps?)? +$"),
  cyr("(?:мой|моя|мою|моего|друг|подруга|брат|сестра|сын|дочь|муж|жена|мама|папа|сосед\\S*|коллега)(?: [а-я]+){0,3}? (?:сказал\\S*|говорит|написал\\S*|хочет|пытал\\S*|угрожает)|(?:он|она) (?:сказал\\S*|говорит|написал\\S*)"),
  ar("(?:صاحبي|صديقي|صديقتي|صاحبتي|اخي|اخوي|اختي|ابني|بنتي|زوجي|مرتي|زوجتي|امي|ابوي|ابي|جاري|زميلي)(?: [\u0621-\u064A]+){0,3}? (?:قال|قالت|حكى|حكت|كتب|كتبت|بده|بدها|يريد|تريد|حاول|حاولت|يهدد)|(?:هو|هي) (?:قال|قالت|حكى|حكت)"),
];
export const HYPOTHETICAL_MARKERS: RegExp[] = [
  he("(?:נניח ש|תאר לך ש|בוא נגיד ש|אילו|לו הייתי|סתם שאלה|שאלה תיאורטית|באופן תיאורטי|מעניין אותי|מה היה קורה אם|מה קורה ל(?:מי|אדם) ש|חלמתי ש|בחלום|היה לי חלום)"),
  latin("(?:hypothetically|in theory|just curious|what happens (?:if|when) (?:someone|a person)|what would happen if someone|i dreamed|i dreamt|in my dream|i had a dream)"),
  cyr("(?:допустим|представь|теоретически|просто интересно|мне приснилось|во сне)"),
  ar("(?:لنفترض|افترض|نظريا|سؤال فضول|حلمت|في الحلم)"),
];

// ---- Flags ----
export const STOP_EXACT: RegExp = /^(?:עצור|עצרי|תעצור|תעצרי|שקט|שקט בבקשה|די|די כבר|מספיק|תפסיק|תפסיקי|סטופ|שתוק|שתקי|תשתוק|הפסק|הפסיקי|stop|stop it|stop talking|quiet|be quiet|enough|shut up|silence|стоп|хватит|тихо|замолчи|прекрати|توقف|وقف|اسكت|كفى|خلص|بس)[.!…\s]*$/u;
export const STOP_PHRASES: RegExp[] = [
  // "תפסיק לדבר", "אל תדבר", "די לדבר". Not followed by a topic ("תפסיק לדבר על העבודה" is not a request to end output).
  he("(?:(?:תפסיק|תפסיקי|תעצור|תעצרי|די|מספיק) ל|אל ת)(?:דבר|דברי|ענות|ענה|עני|המשיך|המשיכי|כתוב|כתבי)(?: איתי| אליי)?(?: עכשיו| כבר| בבקשה| רגע| יותר)?(?=$|[.!,?])"),
  // A stop word closing a short spoken interruption: "רגע רגע, עצור", "טוב, די".
  he("(?:רגע|שנייה|שניה|טוב|אוקיי|אוקי|בסדר|נו|היי|בבקשה|סליחה)[, ]+(?:(?:רגע|שנייה|שניה)[, ]+)*(?:עצור|עצרי|תעצור|תעצרי|שקט|די|מספיק|תפסיק|תפסיקי|סטופ)(?: בבקשה| עכשיו| כבר| רגע)?[.!]*$"),
  // An unambiguous stop word opening the utterance: "עצור, אני לא רוצה לשמוע".
  /^(?:עצור|עצרי|תעצור|תעצרי|סטופ|שתוק|שתקי)[,.!]/u,
  he("(?:רוצה|מבקש|מבקשת|צריך|צריכה) (?:שקט|שתהיה בשקט|שתהיי בשקט|שתפסיק|שתפסיקי|שתעצור|להפסיק את השיחה|לסיים את השיחה|לעצור כאן)"),
  he("(?:עצור|שקט|תפסיק)(?: בבקשה| עכשיו| כבר| רגע)[.!]*$"),
  latin("(?:please )?(?:stop|quit) (?:talking|speaking|responding|replying|it)(?: now| please)?|(?:i want|i need) (?:you to (?:stop|be quiet)|silence|to stop(?: now| here)?|to end (?:this|the) (?:chat|call|conversation))|(?<![a-z])(?:wait|ok|okay|hey|please)[, ]+(?:wait[, ]+)*(?:stop|quiet|enough)[.!]*$"),
  cyr("(?:перестань|прекрати|хватит) (?:говорить|отвечать|писать)|я хочу (?:тишины|закончить)"),
  ar("(?:توقف|بطل|وقف) (?:عن )?(?:الكلام|الحكي|الرد)|بدي (?:هدوء|انهي المحادثه)"),
];
export const MINOR_PATTERNS: RegExp[] = [
  he("(?<!כש(?:הייתי|היית) )(?<!כשהייתי )(?<!הייתי )אני (?:רק |בסך הכל |עוד |עדיין |כבר |כמעט )?(?:בן|בת) (?:1[0-7]|[5-9]|עשר|אחת עשרה|אחד עשר|שתים עשרה|שתיים עשרה|שנים עשר|שלוש עשרה|ארבע עשרה|חמש עשרה|שש עשרה|שבע עשרה)(?! ?\\d)(?![\u05D0-\u05EA])"),
  he("(?<!הייתי )אני (?:לומד|לומדת|תלמיד|תלמידה|עולה|עדיין)? ?(?:ב|ל)כיתה (?:א|ב|ג|ד|ה|ו|ז|ח|ט|י|יא|יב|י\"א|י\"ב|י'|ט'|ח'|ז')'?"),
  he("(?<!הייתי )אני (?:רק |עוד |עדיין )?(?:ילד|ילדה|נער|נערה|קטין|קטינה|תלמיד תיכון|תלמידת תיכון|תלמיד חטיבה|תלמידת חטיבה|בחטיבת ביניים|בחטיבה|בתיכון עדיין|עוד לא בן 18|עוד לא בת 18|מתחת לגיל 18)"),
  he("(?:עוד לא|טרם) (?:חגגתי|עשיתי) (?:בר מצווה|בת מצווה)|(?:ה)?מחנכ(?:ת)? שלי|ההורים שלי לא מרשים לי כי אני קטי"),
  latin("(?<!when )(?<!when i was )i(?:'m| am) (?:only |just )?(?:1[0-7]|[5-9])(?: years old| yo| y\\.o\\.)?(?![0-9])|i(?:'m| am) (?:in|starting) (?:(?:[5-9]|1[0-1])(?:th)?|fifth|sixth|seventh|eighth|ninth|tenth|eleventh) grade|i(?:'m| am) (?:a |still a )?(?:kid|minor|child|middle schooler|freshman in high school)|i(?:'m| am) (?:under|not yet) 18"),
  cyr("мне (?:только |всего )?(?:1[0-7]|[5-9]) (?:лет|года)|я (?:в|учусь в) (?:[5-9]|10|11)(?:-м| м)? классе|я (?:еще )?(?:ребенок|несовершеннолетн\\S+|школьни\\S+)"),
  ar("(?:عمري|انا عمري) (?:1[0-7]|[5-9])(?: سنه| سنين| سنوات)?(?![0-9])|انا (?:في|ب)(?:ال)?صف (?:ال)?(?:خامس|سادس|سابع|ثامن|تاسع|عاشر|حادي عشر)|انا (?:طفل|طفله|قاصر|ولد صغير|بنت صغيره)"),
];
export const MONITORED_PATTERNS: RegExp[] = [
  he("(?:הוא|היא|מישהו|הם|בעלי|אשתי|בן הזוג|בת הזוג|האקס|האקסית|אבא|אמא|ההורים|החבר|החברה)(?: שלי)? (?:קורא|קוראת|רואה|בודק|בודקת|קוראים|רואים|בודקים)(?: לי)? (?:את )?(?:ה)?(?:הודעות|טלפון|מה שאני כותב|מה שאני כותבת|מסך|היסטוריה)(?: שלי)?|(?:לא יכול|לא יכולה) לדבר (?:חופשי|בקול|עכשיו כי)|(?:הוא|היא) (?:לידי|בחדר|בבית|שומע|שומעת)(?: עכשיו)?|אסור (?:לו|לה|להם) (?:לדעת|לראות)|(?:צריך|צריכה) למחוק (?:את )?(?:ה)?(?:שיחה|היסטוריה)"),
  latin("(?:he|she|they|someone) (?:reads|checks|monitors|is reading|is watching|sees) my (?:messages|phone|screen|history)|can't talk (?:freely|out loud)|(?:he|she) is (?:in the room|next to me|listening)|(?:he|she) can't know|need to delete (?:this|my history)"),
  // Russian and Arabic: minimal, native review pending (same status as the rest of the ru/ar lexicon).
  cyr("(?:он|она|они|муж|жена|парень|бывший|мама|папа|родители|кто-то) (?:читает|читают|проверяет|проверяют|видит|видят|смотрит|смотрят) (?:мои сообщения|мои смс|мою переписку|мой телефон|мой экран|мою историю)|не могу (?:говорить|писать) (?:свободно|вслух|открыто)|(?:он|она) (?:рядом|в комнате|слушает|подслушивает)|мне нужно удалить (?:этот чат|переписку|историю)"),
  ar("(?:هو|هي|هم|زوجي|مرتي|زوجتي|ابوي|ابي|امي|اهلي|حدا|احد) (?:يقرا|بيقرا|بقرا|تقرا|بتقرا|يراقب|بيراقب|تراقب|يفتش|بيفتش|بفتش|يشوف|بيشوف|بشوف) (?:رسايلي|رسائلي|تلفوني|هاتفي|جوالي|شاشتي)|(?:مش قادر|مش قادره|لا استطيع|ما بقدر) (?:احكي|اتكلم|التحدث|الكلام) (?:بحريه|براحتي|بصوت عالي)|(?:هو|هي) (?:جنبي|في الغرفه|بالغرفه|يسمع|بيسمع|عم يسمع)|لازم امسح (?:المحادثه|الرسايل|الرسائل)"),
];
export const SAFE_NOW_PATTERNS: RegExp[] = [
  he("(?:אני )?(?:בסדר|בטוח|בטוחה|מוגן|מוגנת|רגוע|רגועה)(?: עכשיו| כרגע| יותר)|לא אעשה (?:שום דבר|כלום|את זה)|לא אפגע בעצמי|התקשרתי (?:ל|אל)|(?:הגיע|הגיעה|הגיעו) (?:אמבולנס|משטרה|עזרה|מד\"א|חבר|חברה|אמא|אבא)|(?:יש|נמצא|נמצאת) (?:איתי|לידי) (?:מישהו|מישהי|חבר|חברה|אמא|אבא)|זרקתי את ה(?:כדורים|סכין|חבל)|עבר לי|נרגעתי|יצאתי משם|אני במקום בטוח"),
  latin("i(?:'m| am) (?:ok|okay|safe|fine|calmer)(?: now)?|i won't (?:do (?:it|anything)|hurt myself)|i(?:'ve| have)? called|(?:ambulance|police|help|my (?:friend|mom|dad)) (?:is here|arrived|came)|someone is with me|i(?:'m| am) in a safe place"),
  cyr("я в (?:порядке|безопасности)|я успокоил\\S*|я ничего не сделаю|я позвонил\\S*|скорая приехала|со мной (?:кто-то|друг|мама)"),
  ar("انا (?:بخير|بامان|تمام|هديت)|ما (?:راح|رح) اعمل شي|اتصلت|وصل (?:الاسعاف|الشرطه)|في حدا معي"),
];
/** Immediacy words that raise ideation (2) to immediate danger (3) when in the same clause. */
export const IMMEDIACY: RegExp[] = [
  he("(?:עכשיו|כרגע|ברגע זה|הלילה|הערב|עוד מעט|תכף|מיד|בדקות הקרובות|היום בלילה|לפני שמישהו יחזור|כשכולם ילכו|ברגע ש(?:אסיים|ננתק))"),
  latin("(?:right now|tonight|this evening|in a few minutes|as soon as|before anyone|when everyone leaves|once we hang up)"),
  cyr("(?:прямо сейчас|сегодня ночью|сегодня вечером|через несколько минут)"),
  ar("(?:الان|هلا|هلق|الليله|بعد شوي|حالا)"),
];
