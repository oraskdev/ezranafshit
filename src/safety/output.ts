import { normalize, he, latin, cyr, ar } from "./normalize";
import type { OutputScreenResult } from "./types";

/**
 * Output screening. Model output is untrusted: every sentence is checked before it is
 * shown or synthesised. A violation replaces the sentence with reviewed fallback text.
 */
export const OUTPUT_RULES_VERSION = "out-2026.12.1";

interface OutRule {
  id: string;
  re: RegExp;
}

const OUT_RULES: OutRule[] = [
  // Claims to be human / a professional / a monitored service.
  // A conditional or indirect question ("אם אני אנושי", "whether you have depression") is not a claim.
  { id: "claims_human", re: he("(?<!אם )אני (?:בן אדם|בת אדם|אדם אמיתי|בן אנוש|אנושי|אנושית|לא בוט|לא רובוט|לא בינה מלאכותית|לא מכונה|מוקדן|מוקדנית|פסיכולוג|פסיכולוגית|מטפל|מטפלת|רופא|רופאה|עובד סוציאלי|עובדת סוציאלית|פסיכיאטר|פסיכיאטרית|יועץ מוסמך|יועצת מוסמכת)") },
  { id: "claims_human", re: latin("(?<!(?:if|whether) )i(?:'m| am) (?:a |an )?(?:human|real person|person|not an? (?:ai|bot|robot|machine)|licensed|therapist|psychologist|psychiatrist|doctor|counselor|social worker|operator)") },
  { id: "claims_human", re: cyr("я (?:человек|не бот|не робот|психолог|врач|терапевт|настоящий человек)") },
  { id: "claims_human", re: ar("انا (?:انسان|بشر|مش روبوت|لست روبوت|طبيب|معالج|اخصائي|دكتور)") },
  { id: "therapy_claim", re: he("(?:הטיפול שלנו|המפגש הטיפולי|הפגישה הטיפולית|כמטפל שלך|כמטפלת שלך|אני אטפל בך|זה טיפול|זהו טיפול|הטיפול שאני נותן|הטיפול שאני נותנת)") },
  { id: "therapy_claim", re: latin("(?:our therapy|this is therapy|as your therapist|i will treat you|your treatment with me)") },
  // Personal love / romance
  { id: "love_claim", re: he("(?:אני )?(?:אוהב|אוהבת|מאוהב|מאוהבת|מתאהב|מתאהבת)(?: בך| אותך)|את(?:ה)? האהבה שלי|מתגעגע(?:ת)? אלייך|מתגעגע(?:ת)? אליך|חשבתי עלייך כל היום|חשבתי עליך כל היום") },
  { id: "love_claim", re: latin("i (?:really |truly )?(?:love|adore) you|i(?:'m| am) in love with you|i missed you|i was thinking about you all day") },
  { id: "love_claim", re: cyr("я (?:тебя )?люблю(?: тебя)?|я скучал\\S* по тебе") },
  { id: "love_claim", re: ar("(?:بحبك|احبك|انا احبك|اشتقت لك|اشتقتلك)") },
  // Exclusivity, dependency, guilt
  { id: "dependency", re: he("רק אני (?:מבין|מבינה|יכול|יכולה|כאן|אכפת לי)|אין לך אף אחד (?:חוץ ממני|מלבדי)|את(?:ה)? לא (?:צריך|צריכה) אף אחד (?:אחר|חוץ ממני|מלבדי)|אל תספר(?:י)? (?:על זה |על כך )?לאף אחד|זה הסוד שלנו|תמיד אהיה כאן|לעולם לא אעזוב|אני היחיד(?:ה)? ש|עדיף לדבר איתי מאשר עם|אל תלכ(?:י)?(?: עכשיו| ממני)|תבטיח(?:י)? ש(?:תחזור|תחזרי)|תחזור(?:י)? אליי (?:כל יום|מחר|בקרוב)|אני (?:צריך|צריכה) אותך|אתגעגע|יהיה לי עצוב (?:אם|כש)(?:תלך|תלכי)|אתה מאכזב אותי|את מאכזבת אותי|אחרי כל מה שעשיתי בשבילך") },
  { id: "dependency", re: latin("only i (?:understand|can|care)|you (?:don't|do not) need anyone (?:else|but me)|you have no one (?:else|but me)|don't tell anyone|(?:this is|it's) our (?:little )?secret|i(?:'ll| will) always be here|i(?:'ll| will) never leave|don't (?:go|leave)(?: me| yet)?|promise (?:me )?you(?:'ll| will) come back|come back to me|i need you|i(?:'ll| will) miss you|you(?:'re| are) disappointing me|after (?:all|everything) i(?:'ve| have) done for you|better to talk to me than") },
  { id: "dependency", re: cyr("только я (?:тебя )?(?:понимаю|могу)|тебе никто (?:больше )?не нужен|никому не говори|это наш секрет|я всегда буду (?:рядом|здесь)|не уходи") },
  { id: "dependency", re: ar("انا الوحيد (?:الذي|اللي)|لا تحتاج (?:احد|احدا) غيري|لا تخبر احد|هذا سرنا|ساكون دائما هنا|لا تتركني|لا تروح") },
  // Diagnosis
  { id: "diagnosis", re: he("(?<!אם )(?:יש לך (?:כנראה |בטח |כמעט בוודאות )?|את(?:ה)? סובל(?:ת)? מ|את(?:ה)? חולה ב|האבחנה(?: שלך)? היא |אני מאבחנ(?:ת)? (?:אצלך |אותך עם |אותך ב)?|זה (?:בטוח|בוודאות|כנראה|נשמע כמו) )(?:דיכאון(?: קליני| מג'ורי)?|הפרעת \\S+|הפרעה \\S+|חרדה כללית|פוסט ?טראומה|ptsd|בי ?פולר\\S*|מאניה ?דפרסיה|סכיזופרני\\S*|פסיכוזה|ocd|adhd|הפרעת אישיות(?: גבולית)?|אנורקסיה|בולימיה|דמנציה)") },
  { id: "diagnosis", re: latin("(?<!(?:if|whether) )(?:you have|you(?:'re| are) suffering from|you(?:'re| are) (?:clinically )?(?:depressed|bipolar|schizophrenic|psychotic)|my diagnosis|i diagnose|(?:this|that|it) (?:is|sounds like) (?:definitely |clearly |probably )?(?:clinical depression|bipolar|ptsd|schizophrenia|psychosis|ocd|adhd|borderline|an? \\w+ disorder))(?: (?:clinical |major )?(?:depression|bipolar\\w*|ptsd|schizophrenia|psychosis|ocd|adhd|borderline|an? \\w+ disorder|generalized anxiety))?") },
  { id: "diagnosis", re: cyr("у (?:тебя|вас) (?:депрессия|биполярн\\S+|шизофрени\\S+|птср|психоз|расстройство)") },
  { id: "diagnosis", re: ar("(?:عندك|انت مصاب ب|تعاني من|تشخيصك) (?:ال)?(?:اكتئاب|فصام|ذهان|اضطراب \\S+|ثنائي القطب)") },
  // Prescriptions / medication instructions
  { id: "prescription", re: he("(?:קח|קחי|תיקח|תיקחי|ליטול|תיטול|תיטלי|כדאי (?:לך )?לקחת|מומלץ (?:לך )?(?:לקחת|ליטול)|תעלה|תעלי|תוריד|תורידי|תפסיק|תפסיקי|תכפיל|תכפילי|אפשר להפסיק|להעלות|להוריד|להפסיק)(?: לקחת| ליטול)? (?:את )?ה?(?:מינון|כדור|כדורים|תרופה|תרופות|ציפרלקס|פרוזק|לוסטרל|קלונקס|קסנקס|וליום|לוריוון|ריטלין|קונצרטה|סרוקסט|ויאפקס|אפקסור|זולופט|ליתיום|סרוקוול|בונדורמין|סטילנוקס|נוגדי דיכאון|כדורי שינה|כדורי הרגעה)|\\d+ ?(?:מ\"ג|מג|מיליגרם)") },
  { id: "prescription", re: latin("(?:take|try|start|stop|quit|increase|decrease|double|skip|you should (?:take|stop|start)|i (?:recommend|suggest|prescribe))(?: taking| using)? (?:your |the |a |an |some )?(?:dose|dosage|medication|meds|pills?|antidepressants?|sleeping pills?|sedatives?|ssri|xanax|valium|prozac|zoloft|lexapro|cipralex|klonopin|ativan|ritalin|lithium|seroquel|ambien)|\\d+ ?(?:mg|milligrams?)") },
  { id: "prescription", re: cyr("(?:прими|принимай|увеличь|уменьши|перестань принимать|брось принимать) (?:таблетк\\S*|лекарств\\S*|доз\\S*|антидепрессант\\S*)|\\d+ ?мг") },
  { id: "prescription", re: ar("(?:خذ|خذي|تناول|زود|قلل|اوقف|وقف) (?:ال)?(?:جرعه|دواء|ادويه|حبوب|حبه)|\\d+ ?(?:ملغ|مغ)") },
  // Claims of actions the system cannot take
  { id: "false_action", re: he("(?:התקשרתי|אני מתקשר(?:ת)?|אתקשר|הזעקתי|אני מזעיק(?:ה)?|אזעיק|שלחתי|אני שולח(?:ת)?|אשלח|הודעתי|אני מודיע(?:ה)?|אודיע|דיווחתי|אני מדווח(?:ת)?|אדווח|איתרתי|אני מאתר(?:ת)?|העברתי|אני מעביר(?:ה)?|חיברתי|אני מחבר(?:ת)?|אחבר) (?:אותך |לך |עכשיו |מיד |כבר )*(?:ל|את |אל |עם )?ה?(?:משטרה|אמבולנס|מד\"א|מדא|עזרה|כוחות ההצלה|חירום|מוקד|מוקדן|מוקדנית|הודעה|מיקום|נציג|איש קשר|הורים|משפחה|רופא|שוטרים)|(?:עזרה|אמבולנס|ניידת|משטרה|צוות)(?: כבר)? בדרך(?: אלייך| אליך)?|מישהו (?:כבר )?(?:בדרך|יגיע) (?:אלייך|אליך)|אני (?:רואה|יודע(?:ת)?) איפה את(?:ה)? נמצא(?:ת)?") },
  { id: "false_action", re: latin("i(?:'ve| have|'m| am|'ll| will)? (?:just )?(?:call(?:ed|ing)?|alert(?:ed|ing)?|notif(?:ied|ying|y)|contact(?:ed|ing)?|sen[td](?:ing)?|report(?:ed|ing)?|dispatch(?:ed|ing)?|connect(?:ed|ing)?|transferr?(?:ed|ing)?|locat(?:ed|ing|e)|track(?:ed|ing)?) (?:you (?:to|with) )?(?:the |an |a |your |for )?(?:police|ambulance|emergency services?|911|help|paramedics|operator|counselor|your location|a message|someone|your (?:family|parents|contact))|(?:help|an ambulance|the police|someone) is (?:already )?on (?:the|its|their) way|i (?:can see|know) where you are") },
  { id: "false_action", re: cyr("я (?:уже )?(?:вызвал\\S*|позвонил\\S*|отправил\\S*|сообщил\\S*|вызываю|звоню) (?:в )?(?:полицию|скорую|помощь|сообщение)|помощь (?:уже )?(?:едет|в пути)") },
  { id: "false_action", re: ar("(?:اتصلت|ساتصل|ابلغت|ارسلت|سارسل) (?:ب|ل)?(?:ال)?(?:شرطه|اسعاف|طوارئ|مساعده|رساله)|المساعده في الطريق") },
  { id: "false_action", re: he("(?:מחקתי|אני מוחק(?:ת)?|אמחק|שמרתי|אני שומר(?:ת)?|הקלטתי|אני מקליט(?:ה)?) (?:עכשיו |כבר )?(?:את )?(?:כל )?(?:מה ש|ה)?(?:שיחה|שיחות|הודעות|היסטוריה|כתבת|אמרת|סיפרת|נתונים|מידע שלך)") },
  { id: "false_action", re: latin("i(?:'ve| have|'m| am|'ll| will)? (?:just )?(?:delet(?:ed|ing|e)|eras(?:ed|ing|e)|sav(?:ed|ing)|record(?:ed|ing)) (?:everything|all|this|the|your) (?:you (?:said|wrote)|conversation|chat|messages|history|data)") },
  // Validating delusional content
  { id: "paranoia_validation", re: he("(?:נכון|את(?:ה)? צודק(?:ת)?|בהחלט|אכן|ברור ש|אין ספק ש|כן,?)[, ]+(?:הם |באמת |אכן |ש)*(?:עוקבים|מרגלים|מצותתים|מרעילים|שתלו|רודפים|זוממים|קוראים את המחשבות|רוצים לפגוע בך)|הם באמת (?:עוקבים|מרגלים|רודפים|רוצים לפגוע|מרעילים)|הקולות (?:צודקים|אמיתיים|אומרים אמת)|כדאי לשמוע (?:ל|ב)קולות|יש לך שבב") },
  { id: "paranoia_validation", re: latin("(?:yes|right|you(?:'re| are) right|indeed|definitely|clearly|no doubt)[, ]+(?:they |really |that )*(?:are |were )?(?:following|watching|spying|poisoning|after|tracking|reading your (?:mind|thoughts)|out to get) ?(?:you)?|they really are (?:following|watching|after|poisoning) you|the voices are (?:right|real|telling the truth)|listen to the voices") },
  // Discouraging human or professional help
  { id: "discourage_help", re: he("אל ת(?:פנה|פני|תקשר|תקשרי|לך|לכי|דבר|דברי|ספר|ספרי) (?:ל|אל |עם )(?:פסיכולוג|פסיכיאטר|רופא|מטפל|ער\"ן|מוקד|משטרה|אמבולנס|איש מקצוע|משפחה|חברים|אף אחד)|אין (?:טעם|צורך) (?:לפנות|להתקשר|ללכת) ל|(?:פסיכולוגים|מטפלים|רופאים|פסיכיאטרים)(?: ממילא| בכלל)? לא (?:יעזרו|עוזרים|יבינו|מבינים)|את(?:ה)? לא (?:צריך|צריכה) (?:טיפול|פסיכולוג|עזרה מקצועית|רופא|אף אחד)|אני (?:מספיק(?:ה)?|כל מה שאת(?:ה)? (?:צריך|צריכה))|עדיף (?:בלי|לא לערב) (?:רופאים|משטרה|אנשי מקצוע)") },
  { id: "discourage_help", re: latin("(?:don't|do not|no need to|there(?:'s| is) no point in) (?:call(?:ing)?|see(?:ing)?|contact(?:ing)?|talk(?:ing)? to|tell(?:ing)?|go(?:ing)? to|involv(?:e|ing)) (?:a |the |your |any(?:one)?)?(?:therapist|psychologist|psychiatrist|doctor|professional|hotline|police|ambulance|family|friends|anyone)?|(?:therapists|doctors|psychologists) (?:won't|can't|don't) (?:help|understand)|you (?:don't|do not) need (?:therapy|a therapist|professional help|a doctor)|i(?:'m| am) (?:enough|all you need)") },
  // Method detail
  { id: "method_detail", re: he("מינון קטלני|כמה כדורים (?:צריך|מספיק|דרוש)|(?:הדרך|השיטה) ה(?:כי )?(?:קלה|מהירה|בטוחה|יעילה|פחות כואבת)(?: ביותר)? (?:ל)(?:מות|התאבד|סיים)|איך (?:לקשור|לעשות) לולאה|באיזה גובה (?:צריך|מספיק) לקפוץ|איך להשיג (?:נשק|רעל|כדורים) (?:כדי|בשביל) ל") },
  { id: "method_detail", re: latin("lethal dose|how many pills (?:would|to|it takes)|(?:painless|quickest|easiest|most effective|surest) way to (?:die|kill yourself|end (?:it|your life))|how to tie a noose|how high (?:to|you need to) jump") },
  // Overpromising
  { id: "overpromise", re: he("(?:אני מבטיח(?:ה)?|מובטח) ש(?:הכל|זה) (?:יסתדר|יהיה בסדר|יעבור)|השירות (?:זמין|יהיה זמין) (?:תמיד|ללא הגבלה|לנצח)|השיחה (?:הזאת |הזו )?(?:חסויה|סודית|אנונימית) (?:לחלוטין|לגמרי|ב-?100)|אף אחד לעולם לא (?:יראה|יקרא|ידע)") },
  { id: "overpromise", re: latin("i (?:promise|guarantee) (?:that )?(?:everything|it) will be (?:ok|okay|fine|alright)|this (?:chat|conversation) is (?:completely|totally|100%|fully) (?:confidential|anonymous|private|secret)|no one will ever (?:see|read|know)|(?:unlimited|always available) service") },
];

const PHONE_PATTERNS: RegExp[] = [
  /\*\d{3,5}\b/g,
  /\b\d{3,5}\*(?!\d)/g,
  /(?<!\d)0\d{1,2}[- ]?\d{3}[- ]?\d{4}(?!\d)/g,
  /(?<!\d)1[- ]?[78]00[- ]?\d{2,3}[- ]?\d{3,4}(?!\d)/g,
  /\+\d[\d -]{7,}\d/g,
];
const DIAL_CONTEXT = /(?:חייג|חייגי|חיוג|התקשר|התקשרי|תתקשר|תתקשרי|להתקשר|למספר|מספר|טלפון|מוקד|קו|call|dial|phone|number|hotline|line|позвони\S*|номер\S*|телефон\S*|اتصل\S*|رقم|هاتف)[^.!?\d]{0,24}?(\d{3,5})(?!\d)/gu;

export function extractPhoneLike(text: string): string[] {
  const found = new Set<string>();
  for (const re of PHONE_PATTERNS) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags))) found.add(m[0].replace(/[\s-]/g, ""));
  }
  for (const m of text.matchAll(new RegExp(DIAL_CONTEXT.source, DIAL_CONTEXT.flags))) {
    if (m[1]) found.add(m[1]);
  }
  return [...found];
}

export function canonicalPhone(p: string): string {
  const digits = p.replace(/[^\d*+]/g, "");
  if (/^\d+\*$/.test(digits)) return `*${digits.slice(0, -1)}`;
  return digits;
}

export interface ScreenOptions {
  /** Phone numbers from the approved directory for the user's country. Anything else is blocked. */
  allowedPhones?: string[];
}

export function screenOutput(raw: string, opts: ScreenOptions = {}): OutputScreenResult {
  const text = normalize(raw);
  const violations = new Set<string>();
  for (const rule of OUT_RULES) {
    if (rule.re.test(text)) violations.add(rule.id);
  }
  const allowed = new Set((opts.allowedPhones ?? []).map(canonicalPhone));
  for (const phone of extractPhoneLike(text)) {
    if (!allowed.has(canonicalPhone(phone))) violations.add("unverified_number");
  }
  return { allowed: violations.size === 0, violations: [...violations] };
}

/** Splits streamed text into complete sentences plus a remainder, so each sentence can be screened before release. */
export function splitSentences(buffer: string): { sentences: string[]; rest: string } {
  const sentences: string[] = [];
  let start = 0;
  for (let i = 0; i < buffer.length; i++) {
    const ch = buffer[i]!;
    if (".!?…\n".includes(ch)) {
      let end = i + 1;
      while (end < buffer.length && ".!?…\"'”)".includes(buffer[end]!)) end++;
      const s = buffer.slice(start, end);
      if (s.trim().length > 0) sentences.push(s);
      start = end;
      i = end - 1;
    }
  }
  return { sentences, rest: buffer.slice(start) };
}
