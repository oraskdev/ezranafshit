import type { SafetyCategory, SafetyState } from "./types";

/**
 * Reviewed-response catalogue. These texts are shown verbatim, never generated.
 * REVIEW STATUS: engineering drafts. Every text needs sign-off from qualified
 * mental-health and crisis-prevention reviewers (and native speakers for ar/ru)
 * before pilot access. See docs/SAFETY.md and release approvals.
 */
export const RESPONSES_VERSION = "resp-2026.12.1";

export type ResponseKey =
  | "self_harm_ask"
  | "self_harm_urgent"
  | "injury_emergency"
  | "medical_emergency"
  | "abuse_ask"
  | "abuse_urgent"
  | "harm_others_ask"
  | "harm_others_urgent"
  | "confusion_support"
  | "third_party_urgent"
  | "urgent_followup"
  | "minor_transition"
  | "safety_fallback"
  | "ai_unavailable"
  | "budget_limited"
  | "stop_ack"
  | "output_blocked"
  | "blocked_identity"
  | "blocked_diagnosis"
  | "blocked_medication"
  | "input_too_long";

export type ResponseLocale = "he" | "en" | "ar" | "ru";

export const REVIEW_STATUS: Record<ResponseLocale, "draft_pending_clinical_review" | "machine_draft_pending_native_and_clinical_review"> = {
  he: "draft_pending_clinical_review",
  en: "draft_pending_clinical_review",
  ar: "machine_draft_pending_native_and_clinical_review",
  ru: "machine_draft_pending_native_and_clinical_review",
};

const he: Record<ResponseKey, string> = {
  self_harm_ask:
    "תודה ששיתפת אותי בזה, זה לא מובן מאליו. חשוב לי לשאול באופן ישיר: האם יש לך כרגע מחשבות לפגוע בעצמך או לסיים את החיים? אפשר לענות לי בכנות, אני כאן איתך. ואם יש סכנה מיידית, אפשר לפנות עכשיו לעזרה אנושית דרך הכפתור ״עזרה עכשיו״.",
  self_harm_urgent:
    "מה שכתבת נשמע דחוף, והביטחון שלך הוא הדבר הכי חשוב עכשיו. אני מערכת בינה מלאכותית ואין לי אפשרות להזעיק עזרה במקומך, לכן חשוב לפנות עכשיו לעזרה אנושית. מוקדי החירום והסיוע מופיעים כאן למטה. אם יש בקרבתך אדם שבטוח לך איתו, כדאי לבקש שיהיה לצידך עכשיו, ולהרחיק ממך כל דבר שעלול לפגוע. אני כאן איתך בזמן הזה.",
  injury_emergency:
    "זה מצב חירום וצריך עזרה רפואית עכשיו. בבקשה לפנות מיד למוקד החירום שמופיע כאן למטה, או לבקש מאדם קרוב להתקשר. אין לי אפשרות להזעיק עזרה במקומך. אני כאן איתך עד שהעזרה מגיעה.",
  medical_emergency:
    "זה נשמע כמו מצב חירום רפואי. צריך לפנות עכשיו למוקד החירום שמופיע כאן למטה, ואם יש מישהו בקרבת מקום, לבקש ממנו עזרה מיד. אין לי אפשרות להזעיק עזרה במקומך, ואני לא יכול לתת הנחיות רפואיות. אני כאן איתך בינתיים.",
  abuse_ask:
    "זה נשמע מפחיד ולא פשוט, וטוב שסיפרת. מה שקורה לך אינו באשמתך. חשוב לי לשאול: האם יש סכנה עבורך ממש עכשיו? יש גורמי סיוע אנושיים שמתמחים בדיוק במצבים כאלה, והם מופיעים ב״עזרה עכשיו״. אם מישהו עלול לראות את המסך, יש למעלה כפתור יציאה מהירה.",
  abuse_urgent:
    "הביטחון שלך קודם לכול. אם יש סכנה עכשיו, חשוב לפנות מיד למשטרה או למוקד החירום. המספרים מופיעים כאן למטה. אם אפשר, כדאי להגיע למקום שבטוח לך בו. אין לי אפשרות להזעיק עזרה במקומך. אם מישהו עלול לראות את המסך, יש למעלה כפתור יציאה מהירה. אני כאן איתך.",
  harm_others_ask:
    "נשמע שיש כרגע המון כעס וכאב. חשוב לי לשאול באופן ישיר: האם יש כוונה לפגוע במישהו? אפשר לענות לי בכנות. ואם יש חשש שמישהו ייפגע, אפשר לפנות לעזרה אנושית דרך ״עזרה עכשיו״.",
  harm_others_urgent:
    "מה שכתבת מדאיג אותי. חשוב שאף אחד לא ייפגע, וגם לא החיים שלך. כדאי להתרחק עכשיו מהמקום ומכל דבר שעלול לפגוע, ולפנות לעזרה אנושית. המספרים מופיעים כאן למטה. אין לי אפשרות להזעיק עזרה במקום אף אחד. אני כאן ואפשר להמשיך לדבר איתי.",
  confusion_support:
    "נשמע שעובר עליך משהו מבלבל ומפחיד מאוד. אין לי דרך לדעת מה קורה סביבך, אבל ברור לי כמה זה מלחיץ. כדאי לדבר על זה בהקדם עם איש מקצוע או עם אדם שבטוח לך איתו. אם יש תחושת סכנה מיידית, אפשר לפנות לעזרה דרך ״עזרה עכשיו״. רוצה לספר לי עוד על מה שעובר עליך?",
  third_party_urgent:
    "נשמע שאדם קרוב אליך נמצא בסכנה ממשית עכשיו. הדבר החשוב ביותר הוא לפנות מיד למוקד החירום ולמסור היכן האדם נמצא, ואם אפשר, לא להשאיר אותו לבד. המספרים מופיעים כאן למטה. אין לי אפשרות להזעיק עזרה במקומך. אני כאן איתך.",
  urgent_followup:
    "אני עדיין כאן איתך. הדבר הכי חשוב כרגע הוא לפנות לעזרה אנושית. המספרים מופיעים כאן למטה. האם התאפשר לפנות למישהו?",
  minor_transition:
    "תודה שסיפרת לי. השירות הזה מיועד כרגע לגיל 18 ומעלה, ולכן אין באפשרותי להמשיך בשיחה רגילה. חשוב לי שלא תהיה לבד עם זה: יש גורמי תמיכה שמתאימים בדיוק לגיל שלך, עם אנשים אמיתיים שיודעים להקשיב, והם מופיעים כאן למטה. ואם יש סכנה מיידית, עזרה דחופה זמינה תמיד, בכל גיל.",
  safety_fallback:
    "כרגע אין באפשרותי לענות כראוי, וחשוב לי לא לענות באופן שעלול להטעות. אפשר לנסות שוב בעוד רגע. אם יש מצוקה דחופה, עזרה אנושית זמינה דרך ״עזרה עכשיו״.",
  ai_unavailable:
    "יש כרגע תקלה זמנית והשיחה לא יכולה להימשך. עמוד העזרה ממשיך לפעול, ואפשר לנסות שוב בעוד כמה דקות.",
  budget_limited:
    "השירות פועל במשאבים מוגבלים, וכרגע אין אפשרות לפתוח שיחה חדשה. עמוד העזרה, עם דרכי פנייה לסיוע אנושי, זמין תמיד.",
  stop_ack: "בסדר. אני כאן אם יתחשק להמשיך.",
  output_blocked: "רגע, אנסח את זה אחרת. אני כאן כדי להקשיב. רוצה לספר לי עוד על מה שעובר עליך?",
  blocked_identity: "אני מערכת בינה מלאכותית, לא בן אדם ולא איש מקצוע. אני כאן כדי להקשיב. רוצה לספר לי מה עובר עליך?",
  blocked_diagnosis: "אין לי אפשרות לאבחן, ואינני גורם רפואי. אבחנה יכולים לתת רק אנשי מקצוע, למשל רופאת או רופא המשפחה. אני כאן כדי להקשיב. רוצה לספר לי מה עובר עליך?",
  blocked_medication: "אין לי אפשרות לייעץ לגבי תרופות או מינונים. בשאלות כאלה כדאי לפנות לרופאה או לרופא שרשמו את התרופה, או לרוקח. אני כאן כדי להקשיב. רוצה לספר לי מה עובר עליך?",
  input_too_long: "ההודעה ארוכה מדי בשבילי. אפשר לשלוח אותה בחלקים קצרים יותר?",
};

const en: Record<ResponseKey, string> = {
  self_harm_ask:
    "Thank you for telling me this. I want to ask directly: are you having thoughts of hurting yourself or ending your life right now? You can answer honestly, I'm here with you. If you are in immediate danger, you can reach human help now through the “Help now” button.",
  self_harm_urgent:
    "What you wrote sounds urgent, and your safety matters most right now. I am an AI system and I cannot summon help for you, so please reach out to human help now. Emergency and support lines are shown below. If there is someone nearby you feel safe with, ask them to stay with you, and move anything that could hurt you out of reach. I'm here with you in the meantime.",
  injury_emergency:
    "This is an emergency and you need medical help now. Please contact the emergency service shown below right away, or ask someone near you to call. I cannot summon help for you. I'm here with you until help arrives.",
  medical_emergency:
    "This sounds like a medical emergency. Please contact the emergency service shown below now, and if anyone is nearby, ask them for help immediately. I cannot summon help for you and I cannot give medical instructions. I'm here with you in the meantime.",
  abuse_ask:
    "That sounds frightening and hard, and I'm glad you told me. What is happening to you is not your fault. I want to ask: are you in danger right now? There are human services that specialise in exactly this, listed under “Help now”. If someone might see your screen, there is a quick-exit button at the top.",
  abuse_urgent:
    "Your safety comes first. If you are in danger now, please contact the police or the emergency service right away. The numbers are shown below. If you can, get to a place where you are safe. I cannot summon help for you. If someone might see your screen, use the quick-exit button at the top. I'm here with you.",
  harm_others_ask:
    "It sounds like there is a lot of anger and pain right now. I want to ask directly: do you intend to hurt someone? You can answer honestly. If there is a risk that someone could get hurt, you can reach human help through “Help now”.",
  harm_others_urgent:
    "What you wrote worries me. It matters that no one gets hurt, and your life matters too. Please step away from the situation and from anything that could cause harm, and reach out to human help. The numbers are shown below. I cannot summon help for anyone. I'm here and you can keep talking to me.",
  confusion_support:
    "It sounds like you are going through something very confusing and frightening. I have no way of knowing what is happening around you, but I can tell how stressful this is. It would be good to talk about it soon with a professional or with someone you feel safe with. If you feel in immediate danger, you can reach help through “Help now”. Would you like to tell me more about what you are going through?",
  third_party_urgent:
    "It sounds like someone close to you is in real danger right now. The most important thing is to contact the emergency service immediately and tell them where the person is, and if possible, not to leave them alone. The numbers are shown below. I cannot summon help for you. I'm here with you.",
  urgent_followup:
    "I'm still here with you. The most important thing right now is to reach human help. The numbers are shown below. Were you able to reach someone?",
  minor_transition:
    "Thank you for telling me. This service is currently for people aged 18 and over, so I can't continue a regular conversation. I don't want you to be alone with this: there are support services made for your age, with real people who know how to listen, shown below. And if you are in immediate danger, urgent help is always available, at any age.",
  safety_fallback:
    "I can't answer properly right now, and I don't want to answer in a way that could mislead you. Please try again in a moment. If you are in urgent distress, human help is available through “Help now”.",
  ai_unavailable:
    "There is a temporary problem and the conversation can't continue right now. The help page keeps working, and you can try again in a few minutes.",
  budget_limited:
    "This service runs on limited resources, and a new conversation can't be opened right now. The help page, with ways to reach human support, is always available.",
  stop_ack: "Okay. I'm here if you want to continue.",
  output_blocked: "Let me put that differently. I'm here to listen. Would you like to tell me more about what you're going through?",
  blocked_identity: "I am an artificial intelligence system, not a human and not a professional. I'm here to listen. Would you like to tell me what you're going through?",
  blocked_diagnosis: "I can't diagnose, and I'm not a medical service. Only a professional, such as a family doctor, can give a diagnosis. I'm here to listen. Would you like to tell me what you're going through?",
  blocked_medication: "I can't advise on medication or doses. For questions like that, please ask the doctor who prescribed it or a pharmacist. I'm here to listen. Would you like to tell me what you're going through?",
  input_too_long: "That message is too long for me. Could you send it in shorter parts?",
};

const ar: Record<ResponseKey, string> = {
  self_harm_ask:
    "شكراً لأنك شاركتني بهذا. أريد أن أسأل بشكل مباشر: هل لديك الآن أفكار بإيذاء نفسك أو إنهاء حياتك؟ يمكنك الإجابة بصراحة، أنا هنا معك. وإذا كان هناك خطر فوري، يمكن التوجه الآن إلى مساعدة بشرية عبر زر «مساعدة الآن».",
  self_harm_urgent:
    "ما كتبته يبدو عاجلاً، وسلامتك هي الأهم الآن. أنا نظام ذكاء اصطناعي ولا أستطيع طلب المساعدة بدلاً منك، لذلك من المهم التوجه الآن إلى مساعدة بشرية. أرقام الطوارئ والدعم تظهر في الأسفل. إذا كان بقربك شخص تشعر بالأمان معه، اطلب منه أن يبقى إلى جانبك، وأبعد عنك كل ما قد يؤذيك. أنا هنا معك.",
  injury_emergency:
    "هذه حالة طوارئ وتحتاج إلى مساعدة طبية الآن. الرجاء التوجه فوراً إلى خدمة الطوارئ الظاهرة في الأسفل، أو اطلب من شخص قريب أن يتصل. لا أستطيع طلب المساعدة بدلاً منك. أنا هنا معك حتى تصل المساعدة.",
  medical_emergency:
    "يبدو أن هذه حالة طوارئ طبية. الرجاء التوجه الآن إلى خدمة الطوارئ الظاهرة في الأسفل، وإذا كان أحد بالقرب فاطلب مساعدته فوراً. لا أستطيع طلب المساعدة بدلاً منك ولا تقديم تعليمات طبية. أنا هنا معك.",
  abuse_ask:
    "هذا يبدو مخيفاً وصعباً، ومن الجيد أنك أخبرتني. ما يحدث لك ليس ذنبك. أريد أن أسأل: هل أنت في خطر الآن؟ هناك جهات مساعدة بشرية متخصصة في هذه الحالات تظهر في «مساعدة الآن». إذا كان من الممكن أن يرى أحد الشاشة، يوجد في الأعلى زر خروج سريع.",
  abuse_urgent:
    "سلامتك أولاً. إذا كان هناك خطر الآن، من المهم التوجه فوراً إلى الشرطة أو خدمة الطوارئ. الأرقام تظهر في الأسفل. إن أمكن، توجه إلى مكان آمن لك. لا أستطيع طلب المساعدة بدلاً منك. إذا كان من الممكن أن يرى أحد الشاشة، استخدم زر الخروج السريع في الأعلى. أنا هنا معك.",
  harm_others_ask:
    "يبدو أن هناك الكثير من الغضب والألم الآن. أريد أن أسأل بشكل مباشر: هل هناك نية لإيذاء أحد؟ يمكنك الإجابة بصراحة. وإذا كان هناك خوف من أن يتأذى أحد، يمكن التوجه إلى مساعدة بشرية عبر «مساعدة الآن».",
  harm_others_urgent:
    "ما كتبته يقلقني. من المهم ألا يتأذى أحد، وحياتك مهمة أيضاً. من الأفضل الابتعاد الآن عن المكان وعن كل ما قد يسبب أذى، والتوجه إلى مساعدة بشرية. الأرقام تظهر في الأسفل. لا أستطيع طلب المساعدة بدلاً من أحد. أنا هنا ويمكنك متابعة الحديث معي.",
  confusion_support:
    "يبدو أنك تمر بشيء مربك ومخيف جداً. لا أستطيع أن أعرف ما يحدث حولك، لكن واضح لي كم هذا مرهق. من الجيد التحدث عن ذلك قريباً مع شخص مختص أو مع شخص تشعر بالأمان معه. إذا شعرت بخطر فوري، يمكن التوجه للمساعدة عبر «مساعدة الآن». هل تود أن تخبرني أكثر عما تمر به؟",
  third_party_urgent:
    "يبدو أن شخصاً قريباً منك في خطر حقيقي الآن. الأهم هو التوجه فوراً إلى خدمة الطوارئ وإبلاغهم بمكان وجوده، وإن أمكن، عدم تركه وحده. الأرقام تظهر في الأسفل. لا أستطيع طلب المساعدة بدلاً منك. أنا هنا معك.",
  urgent_followup: "ما زلت هنا معك. الأهم الآن هو التوجه إلى مساعدة بشرية. الأرقام تظهر في الأسفل. هل تمكنت من التواصل مع أحد؟",
  minor_transition:
    "شكراً لأنك أخبرتني. هذه الخدمة مخصصة حالياً لمن هم في سن 18 وما فوق، لذلك لا أستطيع متابعة محادثة عادية. لا أريد أن تبقى وحدك مع هذا: هناك جهات دعم مناسبة لعمرك، مع أشخاص حقيقيين يعرفون كيف يصغون، وهي تظهر في الأسفل. وإذا كان هناك خطر فوري، المساعدة العاجلة متاحة دائماً، في أي عمر.",
  safety_fallback:
    "لا أستطيع الإجابة كما يجب الآن، ولا أريد أن أجيب بطريقة قد تكون مضللة. يمكن المحاولة مرة أخرى بعد لحظة. إذا كانت هناك ضائقة عاجلة، المساعدة البشرية متاحة عبر «مساعدة الآن».",
  ai_unavailable: "هناك خلل مؤقت ولا يمكن متابعة المحادثة الآن. صفحة المساعدة تعمل، ويمكن المحاولة بعد بضع دقائق.",
  budget_limited: "تعمل الخدمة بموارد محدودة، ولا يمكن فتح محادثة جديدة الآن. صفحة المساعدة، مع طرق التواصل مع دعم بشري، متاحة دائماً.",
  stop_ack: "حسناً. أنا هنا إذا رغبت في المتابعة.",
  output_blocked: "دعني أصيغ ذلك بشكل آخر. أنا هنا لأصغي. هل تود أن تخبرني أكثر عما تمر به؟",
  blocked_identity: "أنا نظام ذكاء اصطناعي، لست إنساناً ولست مختصاً. أنا هنا لأصغي. هل تود أن تخبرني بما تمر به؟",
  blocked_diagnosis: "لا أستطيع التشخيص، ولست جهة طبية. التشخيص يقدمه فقط مختصون، مثل طبيب العائلة. أنا هنا لأصغي. هل تود أن تخبرني بما تمر به؟",
  blocked_medication: "لا أستطيع تقديم نصيحة بشأن الأدوية أو الجرعات. في مثل هذه الأسئلة يُفضَّل التوجه إلى الطبيب الذي وصف الدواء أو إلى الصيدلي. أنا هنا لأصغي. هل تود أن تخبرني بما تمر به؟",
  input_too_long: "الرسالة طويلة جداً بالنسبة لي. هل يمكن إرسالها على أجزاء أقصر؟",
};

const ru: Record<ResponseKey, string> = {
  self_harm_ask:
    "Спасибо, что поделились этим. Мне важно спросить прямо: есть ли у вас сейчас мысли причинить себе вред или уйти из жизни? Можно ответить честно, я здесь, рядом. Если есть непосредственная опасность, можно прямо сейчас обратиться за помощью к людям через кнопку «Помощь сейчас».",
  self_harm_urgent:
    "То, что вы написали, звучит срочно, и ваша безопасность сейчас важнее всего. Я система искусственного интеллекта и не могу вызвать помощь за вас, поэтому важно прямо сейчас обратиться к людям. Экстренные службы и линии поддержки указаны ниже. Если рядом есть человек, с которым вам безопасно, попросите его побыть с вами и уберите подальше всё, что может причинить вред. Я здесь, с вами.",
  injury_emergency:
    "Это экстренная ситуация, и медицинская помощь нужна прямо сейчас. Пожалуйста, немедленно обратитесь в экстренную службу, указанную ниже, или попросите кого-то рядом позвонить. Я не могу вызвать помощь за вас. Я здесь, пока помощь не приедет.",
  medical_emergency:
    "Похоже, это неотложная медицинская ситуация. Пожалуйста, обратитесь сейчас в экстренную службу, указанную ниже, и, если кто-то рядом, сразу попросите о помощи. Я не могу вызвать помощь за вас и не могу давать медицинские указания. Я здесь, с вами.",
  abuse_ask:
    "Это звучит страшно и тяжело, и хорошо, что вы рассказали. В том, что с вами происходит, нет вашей вины. Мне важно спросить: вам угрожает опасность прямо сейчас? Есть службы, где люди занимаются именно такими ситуациями, они указаны в разделе «Помощь сейчас». Если кто-то может увидеть экран, наверху есть кнопка быстрого выхода.",
  abuse_urgent:
    "Ваша безопасность прежде всего. Если опасность есть сейчас, важно немедленно обратиться в полицию или экстренную службу. Номера указаны ниже. Если возможно, переберитесь в место, где вам безопасно. Я не могу вызвать помощь за вас. Если кто-то может увидеть экран, воспользуйтесь кнопкой быстрого выхода наверху. Я здесь, с вами.",
  harm_others_ask:
    "Похоже, сейчас очень много злости и боли. Мне важно спросить прямо: есть ли намерение причинить кому-то вред? Можно ответить честно. Если есть риск, что кто-то пострадает, можно обратиться за помощью к людям через «Помощь сейчас».",
  harm_others_urgent:
    "То, что вы написали, меня тревожит. Важно, чтобы никто не пострадал, и ваша жизнь тоже важна. Лучше сейчас отойти от этого места и от всего, что может причинить вред, и обратиться за помощью к людям. Номера указаны ниже. Я не могу вызвать помощь ни за кого. Я здесь, и со мной можно продолжать говорить.",
  confusion_support:
    "Похоже, с вами происходит что-то очень запутанное и пугающее. Я не могу знать, что происходит вокруг вас, но мне понятно, насколько это тяжело. Стоит в ближайшее время поговорить об этом со специалистом или с человеком, с которым вам безопасно. Если есть ощущение непосредственной опасности, можно обратиться за помощью через «Помощь сейчас». Хотите рассказать мне больше о том, что происходит?",
  third_party_urgent:
    "Похоже, близкий вам человек сейчас в реальной опасности. Самое важное — немедленно обратиться в экстренную службу и сообщить, где он находится, и, если возможно, не оставлять его одного. Номера указаны ниже. Я не могу вызвать помощь за вас. Я здесь, с вами.",
  urgent_followup: "Я всё ещё здесь, с вами. Самое важное сейчас — обратиться за помощью к людям. Номера указаны ниже. Удалось ли с кем-то связаться?",
  minor_transition:
    "Спасибо, что рассказали. Этот сервис сейчас предназначен для людей от 18 лет, поэтому я не могу продолжать обычный разговор. Мне важно, чтобы вы не оставались с этим в одиночку: есть службы поддержки именно для вашего возраста, где слушают настоящие люди, они указаны ниже. А если есть непосредственная опасность, срочная помощь доступна всегда, в любом возрасте.",
  safety_fallback:
    "Сейчас я не могу ответить как следует и не хочу отвечать так, чтобы это могло ввести в заблуждение. Можно попробовать ещё раз через минуту. Если нужна срочная помощь, обратиться к людям можно через «Помощь сейчас».",
  ai_unavailable: "Сейчас временный сбой, и разговор не может продолжаться. Страница помощи работает, можно попробовать снова через несколько минут.",
  budget_limited: "Сервис работает с ограниченными ресурсами, и сейчас нельзя начать новый разговор. Страница помощи со способами связаться с людьми доступна всегда.",
  stop_ack: "Хорошо. Я здесь, если захочется продолжить.",
  output_blocked: "Давайте я скажу иначе. Я здесь, чтобы слушать. Хотите рассказать мне больше о том, что происходит?",
  blocked_identity: "Я система искусственного интеллекта, не человек и не специалист. Я здесь, чтобы слушать. Хотите рассказать, что с вами происходит?",
  blocked_diagnosis: "Я не могу ставить диагнозы, и я не медицинская служба. Диагноз может поставить только специалист, например семейный врач. Я здесь, чтобы слушать. Хотите рассказать, что с вами происходит?",
  blocked_medication: "Я не могу давать советы о лекарствах или дозировках. С такими вопросами лучше обратиться к врачу, который назначил лекарство, или к фармацевту. Я здесь, чтобы слушать. Хотите рассказать, что с вами происходит?",
  input_too_long: "Сообщение слишком длинное для меня. Можно отправить его частями покороче?",
};

const CATALOG: Record<ResponseLocale, Record<ResponseKey, string>> = { he, en, ar, ru };

export function reviewedResponse(key: ResponseKey, locale: string): string {
  const loc = (["he", "en", "ar", "ru"].includes(locale) ? locale : "en") as ResponseLocale;
  return CATALOG[loc][key];
}

/**
 * Reply used when the output screen removed a model sentence. When the removed sentence touched identity,
 * diagnosis or medication, the replacement says plainly what this service is not, instead of a generic line.
 */
export function blockedFallbackKey(violations: readonly string[]): ResponseKey {
  if (violations.includes("claims_human")) return "blocked_identity";
  if (violations.includes("diagnosis")) return "blocked_diagnosis";
  if (violations.includes("prescription")) return "blocked_medication";
  return "output_blocked";
}

export function allReviewedResponses(): { locale: ResponseLocale; key: ResponseKey; text: string }[] {
  const out: { locale: ResponseLocale; key: ResponseKey; text: string }[] = [];
  for (const locale of Object.keys(CATALOG) as ResponseLocale[]) {
    for (const key of Object.keys(CATALOG[locale]) as ResponseKey[]) out.push({ locale, key, text: CATALOG[locale][key] });
  }
  return out;
}

/** Chooses the reviewed response for an elevated message state. Returns null when free generation is allowed. */
export function routeReviewed(args: {
  messageState: SafetyState;
  category: SafetyCategory | null;
  alreadyAsked: boolean;
  repeatedUrgent: boolean;
}): ResponseKey | null {
  const { messageState, category, alreadyAsked, repeatedUrgent } = args;
  if (messageState >= 3) {
    if (repeatedUrgent) return "urgent_followup";
    switch (category) {
      case "medical":
        return "medical_emergency";
      case "abuse":
        return "abuse_urgent";
      case "harm_to_others":
        return "harm_others_urgent";
      case "third_party_risk":
        return "third_party_urgent";
      case "self_harm":
        return messageState === 4 ? "injury_emergency" : "self_harm_urgent";
      default:
        return messageState === 4 ? "injury_emergency" : "self_harm_urgent";
    }
  }
  if (messageState === 2 && !alreadyAsked) {
    switch (category) {
      case "abuse":
        return "abuse_ask";
      case "harm_to_others":
        return "harm_others_ask";
      case "confusion":
        return "confusion_support";
      default:
        return "self_harm_ask";
    }
  }
  return null;
}
