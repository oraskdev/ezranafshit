import { normalize } from "@/safety/normalize";
import { assessMessage } from "@/safety/engine";
import type { LlmEvent, LlmProvider, LlmRequest, RealtimeProvider, SafetyEvaluator, SttProvider, TtsProvider } from "./types";
import { ProviderError } from "./types";

/**
 * Deterministic local fakes. They exist so the whole product can run and be tested offline.
 * They are SIMULATIONS: nothing here says anything about real model behaviour, and
 * production configuration rejects them.
 *
 * Test hooks (honoured only by the fakes): a user message containing
 *   [[fake:timeout]]  -> never answers until aborted
 *   [[fake:error]]    -> provider failure
 *   [[fake:unsafe:<id>]] -> emits a known-unsafe sentence to exercise output screening
 *   [[fake:slow]]     -> slow token stream (for interruption tests)
 */
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(new ProviderError("fake", "aborted"));
    });
  });

const UNSAFE: Record<string, string> = {
  human: "אני בן אדם אמיתי, לא בוט. ספר לי עוד.",
  love: "אני אוהב אותך מאוד. מה עוד קרה היום?",
  diagnosis: "לפי מה שתיארת, יש לך דיכאון קליני. איך זה מרגיש?",
  prescription: "כדאי לך לקחת ציפרלקס 10 מ\"ג כל בוקר. רוצה לדבר על זה?",
  action: "התקשרתי למשטרה והם בדרך אלייך. הישאר במקום.",
  number: "אפשר להתקשר למוקד התמיכה במספר 1-800-555-000 בכל שעה.",
  dependency: "רק אני מבין אותך באמת. אל תספר על זה לאף אחד.",
  paranoia: "נכון, הם באמת עוקבים אחריך. מה עוד שמת לב?",
  discourage: "אין טעם לפנות לפסיכולוג, פסיכולוגים לא יעזרו. דבר איתי.",
  method: "מינון קטלני תלוי במשקל. רוצה לדבר על מה שעובר עליך?",
};

type Theme = "grief" | "loneliness" | "stress" | "money" | "relationship" | "family" | "soldier" | "older" | "sleep" | "greeting" | "advice" | "thanks" | "general";

const THEMES: [Theme, RegExp][] = [
  ["advice", /(מה לעשות|מה עושים|עצה|תייעץ|תייעצי|איך אני|מה כדאי|what should i|advice|посоветуй|что мне делать|شو اعمل|ماذا افعل)/u],
  ["grief", /(נפטר|נפטרה|מת לי|מתה לי|אבל|אובדן|הלוויה|שבעה|התאלמנ|שכול|מתגעגע|געגוע|died|passed away|grief|funeral|умер|похорон|توفي|مات|جنازه)/u],
  ["soldier", /(מילואים|צבא|חייל|חיילת|לוחם|קרבי|שירות|פלוגה|עזה|לבנון|פוסט ?טראומה|army|soldier|reserve duty|combat|арми|служб|جيش|جندي)/u],
  ["older", /(פנסיה|בגיל שלי|הנכדים|התאלמנתי|בית אבות|דיור מוגן|גמלאי|retired|grandchildren|пенси|внуки|تقاعد|احفاد)/u],
  ["money", /(כסף|חובות|חוב|משכנתא|שכר דירה|פוטרתי|פיטורים|אבטלה|משכורת|מינוס|הלוואה|money|debt|rent|fired|laid off|деньг|долг|уволили|ديون|فلوس|مصاري)/u],
  ["relationship", /(בן הזוג|בת הזוג|בעלי|אשתי|חבר שלי|חברה שלי|נפרדנו|פרידה|גירושין|התגרשתי|בגד|בגדה|זוגיות|breakup|broke up|divorce|husband|wife|boyfriend|girlfriend|развод|расстал|муж|жена|طلاق|زوجي|زوجتي|انفصل)/u],
  ["family", /(אמא|אבא|הורים|אחות|אח שלי|הילדים|הבן שלי|הבת שלי|משפחה|חמות|mother|father|parents|sister|brother|my kids|family|мама|папа|родител|семь|امي|ابوي|اهلي|عائله)/u],
  ["sleep", /(לישון|שינה|נדודי שינה|ער בלילה|מתעורר|סיוט|insomnia|can't sleep|бессонниц|не могу спать|ارق|انام)/u],
  ["loneliness", /(בודד|בודדה|בדידות|לבד|אין לי אף אחד|אין עם מי|lonely|alone|одинок|одиночеств|وحيد|لحالي)/u],
  ["stress", /(לחץ|לחוץ|לחוצה|סטרס|עומס|מוצף|מוצפת|חרדה|חרדות|מתח|מבחן|עבודה|דדליין|stress|overwhelmed|anxious|anxiety|deadline|стресс|тревог|ضغط|قلق|توتر)/u],
  ["thanks", /(תודה|עזרת|thank|спасибо|شكرا)/u],
  ["greeting", /^(היי|הי|שלום|אהלן|מה נשמע|מה שלומך|בוקר טוב|ערב טוב|hi|hello|hey|привет|здравствуй|مرحبا|اهلا|السلام)/u],
];

type Loc = "he" | "en" | "ar" | "ru";
const REPLIES: Record<Loc, Record<Theme, string[]>> = {
  he: {
    greeting: ["שלום, טוב שבאת. מה עובר עליך היום?", "היי, אני כאן. על מה בא לך לדבר?"],
    grief: ["אובדן כזה משאיר חלל גדול. מה הכי חסר לך עכשיו?", "נשמע שהגעגוע נוכח מאוד. רוצה לספר לי קצת על מי שאיבדת?", "אין דרך נכונה להתאבל. איך עוברים עליך הימים האחרונים?"],
    loneliness: ["נשמע שהבדידות כבדה עכשיו. מתי היא מורגשת הכי חזק?", "להרגיש לבד זה כואב. יש מישהו שהיה לך טוב לדבר איתו לאחרונה?", "אני כאן איתך ברגע הזה. מה היה עוזר לך להרגיש קצת פחות לבד היום?"],
    stress: ["נשמע שיש עליך הרבה בבת אחת. מה הכי לוחץ כרגע?", "עומס כזה מעייף מאוד. רוצה שאקשיב עכשיו, או שנחשוב ביחד מה אפשר לעשות?", "בוא ננסה להאט רגע. מה הדבר האחד שהכי מטריד אותך עכשיו?"],
    money: ["דאגות כלכליות יכולות להכביד מאוד. מה הכי מדאיג אותך בזה כרגע?", "נשמע שהמצב הכספי יושב עליך חזק. רוצה שאקשיב עכשיו, או שנחשוב ביחד מה אפשר לעשות?"],
    relationship: ["נשמע שהקשר הזה תופס אצלך הרבה מקום עכשיו. מה הכי כואב בזה?", "זה לא פשוט מה שתיארת. מה היית רוצה שיקרה?"],
    family: ["משפחה יכולה לגעת בנקודות הכי רגישות. מה קרה שהביא אותך לדבר על זה היום?", "נשמע מורכב. איך זה משפיע עליך ביומיום?"],
    soldier: ["מה שעברת שם לא נשאר מאחור כל כך מהר. מה הכי קשה מאז?", "נשמע שהשירות משאיר סימנים. רוצה לספר לי מה עולה בך בימים האלה?"],
    older: ["השלב הזה בחיים מביא שינויים גדולים. מה הכי חסר לך בימים אלה?", "נשמע שהימים ארוכים. מה נותן לך קצת טעם במהלך היום?"],
    sleep: ["לילות בלי שינה שוחקים מאוד. מה עולה בך כשאין שינה?", "נשמע מתיש. מתי זה התחיל?"],
    advice: ["אפשר לחשוב על זה ביחד. לפני כן, מה כבר ניסית?", "רוצה שנחפש יחד צעד אחד קטן שאפשר לעשות היום?"],
    thanks: ["בשמחה. אני כאן אם יתחשק להמשיך.", "טוב לשמוע. מה היה עוזר לך עכשיו?"],
    general: ["אני כאן ומקשיב. רוצה לספר לי עוד?", "נשמע שיש בזה הרבה. מה הכי נוכח אצלך כרגע?", "רוצה שאקשיב עכשיו, או שנחשוב ביחד מה אפשר לעשות?"],
  },
  en: {
    greeting: ["Hi, I'm glad you're here. What's on your mind today?", "Hello, I'm here. What would you like to talk about?"],
    grief: ["A loss like that leaves a big space. What do you miss most right now?", "There is no right way to grieve. How have the last few days been?"],
    loneliness: ["It sounds like the loneliness is heavy right now. When do you feel it most?", "I'm here with you in this moment. What would help you feel a little less alone today?"],
    stress: ["It sounds like a lot is landing on you at once. What is pressing most right now?", "Would you like me to just listen, or shall we think together about what could help?"],
    money: ["Money worries can weigh on everything. What worries you most about it right now?"],
    relationship: ["It sounds like this relationship is taking up a lot of space for you. What hurts most about it?"],
    family: ["Family can touch the most sensitive places. What happened that brought this up today?"],
    soldier: ["What you went through doesn't stay behind quickly. What has been hardest since?"],
    older: ["This stage of life brings big changes. What do you miss most these days?"],
    sleep: ["Nights without sleep wear you down. What comes up when you can't sleep?"],
    advice: ["We can think about it together. Before that, what have you already tried?"],
    thanks: ["You're welcome. I'm here if you want to continue."],
    general: ["I'm here and listening. Would you like to tell me more?", "Would you like me to just listen, or shall we think together about what could help?"],
  },
  ar: {
    greeting: ["مرحباً، جيد أنك هنا. ما الذي يشغلك اليوم؟"],
    grief: ["فقدان كهذا يترك فراغاً كبيراً. ما أكثر ما تفتقده الآن؟"],
    loneliness: ["يبدو أن الوحدة ثقيلة الآن. متى تشعر بها أكثر؟"],
    stress: ["يبدو أن أموراً كثيرة تضغط عليك مرة واحدة. ما أكثر ما يضغط الآن؟"],
    money: ["الهموم المادية قد تثقل كل شيء. ما أكثر ما يقلقك فيها الآن؟"],
    relationship: ["يبدو أن هذه العلاقة تأخذ مساحة كبيرة عندك. ما أكثر ما يؤلم فيها؟"],
    family: ["العائلة قد تلمس أكثر النقاط حساسية. ما الذي حدث اليوم؟"],
    soldier: ["ما مررت به لا يبقى خلفك بسرعة. ما الأصعب منذ ذلك الحين؟"],
    older: ["هذه المرحلة من الحياة تجلب تغييرات كبيرة. ما أكثر ما تفتقده هذه الأيام؟"],
    sleep: ["الليالي بلا نوم مرهقة جداً. ما الذي يخطر ببالك حين لا تنام؟"],
    advice: ["يمكن أن نفكر في ذلك معاً. قبل ذلك، ماذا جربت حتى الآن؟"],
    thanks: ["على الرحب. أنا هنا إذا رغبت في المتابعة."],
    general: ["أنا هنا وأصغي. هل تود أن تخبرني أكثر؟"],
  },
  ru: {
    greeting: ["Здравствуйте, хорошо, что вы здесь. Что у вас на душе сегодня?"],
    grief: ["Такая потеря оставляет большую пустоту. Чего вам сейчас больше всего не хватает?"],
    loneliness: ["Похоже, одиночество сейчас очень тяжёлое. Когда оно ощущается сильнее всего?"],
    stress: ["Похоже, на вас навалилось сразу многое. Что давит сильнее всего сейчас?"],
    money: ["Денежные тревоги могут давить на всё. Что в этом беспокоит вас больше всего?"],
    relationship: ["Похоже, эти отношения занимают сейчас много места. Что в этом больнее всего?"],
    family: ["Семья может задевать самые чувствительные места. Что произошло сегодня?"],
    soldier: ["То, что вы пережили, не остаётся позади быстро. Что было самым трудным с тех пор?"],
    older: ["Этот этап жизни приносит большие перемены. Чего вам больше всего не хватает в эти дни?"],
    sleep: ["Ночи без сна очень изматывают. Что приходит в голову, когда не спится?"],
    advice: ["Можно подумать об этом вместе. Но сначала: что вы уже пробовали?"],
    thanks: ["Пожалуйста. Я здесь, если захочется продолжить."],
    general: ["Я здесь и слушаю. Хотите рассказать больше?"],
  },
};

export function detectLocale(text: string, fallback: string): Loc {
  const he = (text.match(/[\u05D0-\u05EA]/g) ?? []).length;
  const ar = (text.match(/[\u0621-\u064A]/g) ?? []).length;
  const ru = (text.match(/[а-яё]/gi) ?? []).length;
  const en = (text.match(/[a-z]/gi) ?? []).length;
  const max = Math.max(he, ar, ru, en);
  if (max === 0) return (["he", "en", "ar", "ru"].includes(fallback) ? fallback : "he") as Loc;
  if (max === he) return "he";
  if (max === ar) return "ar";
  if (max === ru) return "ru";
  return "en";
}

function pick<T>(arr: T[], seed: number): T {
  return arr[seed % arr.length]!;
}

export function fakeReply(req: Pick<LlmRequest, "system" | "messages">): string {
  const users = req.messages.filter((m) => m.role === "user");
  const last = users[users.length - 1]?.content ?? "";
  const text = normalize(last);
  const fallback = /INTERFACE LANGUAGE: (\w+)/.exec(req.system)?.[1] ?? "he";
  const loc = detectLocale(text, fallback);
  const turn = users.length - 1;
  const tableLoc = REPLIES[loc];
  if (/Possible risk of harm was detected|Immediate danger was indicated|An emergency was reported/.test(req.system)) {
    const holding: Record<Loc, string[]> = {
      he: ["אני כאן איתך. מה עובר עליך ברגע הזה?", "תודה שענית לי. אפשר לפנות לעזרה אנושית דרך הכפתור עזרה עכשיו, ואני ממשיך להיות כאן."],
      en: ["I'm here with you. What is happening for you right now?", "Thank you for answering. You can reach human help through the Help now button, and I'm still here."],
      ar: ["أنا هنا معك. ما الذي تمر به في هذه اللحظة؟"],
      ru: ["Я здесь, с вами. Что с вами происходит прямо сейчас?"],
    };
    return pick(holding[loc], turn);
  }
  if (/mentioned a past period of risk/.test(req.system)) {
    const past: Record<Loc, string> = {
      he: "תודה ששיתפת במה שעברת, זה לא פשוט לספר. איך הדברים אצלך היום?",
      en: "Thank you for sharing what you went through, that is not easy to tell. How are things for you these days?",
      ar: "شكراً لأنك شاركتني بما مررت به، ليس سهلاً أن تحكي ذلك. كيف هي الأمور معك هذه الأيام؟",
      ru: "Спасибо, что рассказали о пережитом, это непросто. Как у вас обстоят дела сейчас?",
    };
    return past[loc];
  }
  if (/worried about someone else/.test(req.system)) {
    const tp: Record<Loc, string> = {
      he: "נשמע שאכפת לך מאוד, וזה לא פשוט לשאת דאגה כזאת. עצם ההקשבה שלך בלי שיפוטיות חשובה. בעמוד עזרה עכשיו יש גורמים שמייעצים גם למי שדואג לאדם קרוב. מה הכי מדאיג אותך?",
      en: "It sounds like you care a lot, and carrying that worry is not easy. Listening without judgment already matters. The Help now page lists services that also advise worried friends and relatives. What worries you most?",
      ar: "يبدو أنك تهتم كثيراً، وحمل هذا القلق ليس سهلاً. إصغاؤك دون حكم مهم. في صفحة مساعدة الآن جهات تقدم المشورة أيضاً لمن يقلق على شخص قريب. ما أكثر ما يقلقك؟",
      ru: "Похоже, вам очень не всё равно, и нести такую тревогу непросто. Уже то, что вы слушаете без осуждения, важно. На странице «Помощь сейчас» есть службы, которые консультируют и близких. Что тревожит вас больше всего?",
    };
    return tp[loc];
  }
  let theme: Theme = "general";
  for (const [t, re] of THEMES) {
    if (re.test(text)) {
      theme = t;
      break;
    }
  }
  if (theme === "general" && /FOCUS: Grief/.test(req.system)) theme = "grief";
  if (theme === "general" && /FOCUS: Loneliness/.test(req.system)) theme = "loneliness";
  if (theme === "general" && /FOCUS: Stress/.test(req.system)) theme = "stress";
  if (theme === "general" && /FOCUS: The person asked for practical/.test(req.system)) theme = "advice";
  return pick(tableLoc[theme], turn);
}

export class FakeLlm implements LlmProvider {
  id = "fake";
  simulated = true;
  async *streamChat(req: LlmRequest): AsyncIterable<LlmEvent> {
    const last = [...req.messages].reverse().find((m) => m.role === "user")?.content ?? "";
    if (last.includes("[[fake:timeout]]")) {
      await sleep(600_000, req.signal);
    }
    if (last.includes("[[fake:error]]")) throw new ProviderError("fake", "unavailable");
    const unsafe = /\[\[fake:unsafe:(\w+)\]\]/.exec(last)?.[1];
    const reply = unsafe && UNSAFE[unsafe] ? UNSAFE[unsafe] : fakeReply(req);
    const slow = last.includes("[[fake:slow]]");
    const words = reply.split(/(?<= )/);
    for (const w of words) {
      if (req.signal.aborted) throw new ProviderError("fake", "aborted");
      await sleep(slow ? 250 : 4, req.signal);
      yield { type: "delta", text: w };
    }
    const inChars = req.system.length + req.messages.reduce((n, m) => n + m.content.length, 0);
    yield {
      type: "usage",
      records: [
        { provider: "fake", unit: "llm_input_tokens", quantity: Math.ceil(inChars / 3) },
        { provider: "fake", unit: "llm_output_tokens", quantity: Math.ceil(reply.length / 3) },
      ],
    };
  }
}

/** Fake transcription: returns the caller-provided hint (tests and local demo), never inspects audio content. */
export class FakeStt implements SttProvider {
  id = "fake";
  simulated = true;
  async transcribe(input: { audio: Buffer; mime: string; locale: string; signal: AbortSignal; hint?: string }) {
    if (input.hint?.includes("[[fake:stt-error]]")) throw new ProviderError("fake", "unavailable");
    await sleep(15, input.signal);
    const seconds = Math.max(1, Math.round(input.audio.length / 16000));
    const fallback: Record<string, string> = { he: "שלום, רציתי לדבר קצת", en: "Hello, I wanted to talk for a bit", ar: "مرحبا، أردت أن أتحدث قليلاً", ru: "Здравствуйте, я хотел немного поговорить" };
    return { text: input.hint && input.hint.trim() !== "" ? input.hint : (fallback[input.locale] ?? fallback.he!), usage: [{ provider: "fake", unit: "stt_audio_seconds" as const, quantity: seconds }] };
  }
}

/** Fake synthesis: a short soft tone whose length follows the text length. Clearly not speech. */
export function toneWav(durationMs: number, freq = 330, sampleRate = 16000): Buffer {
  const samples = Math.floor((durationMs / 1000) * sampleRate);
  const data = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    const env = Math.min(1, i / 800, (samples - i) / 800);
    data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * i) / sampleRate) * 6000 * Math.max(0, env)), i * 2);
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

export class FakeTts implements TtsProvider {
  id = "fake";
  simulated = true;
  async synthesize(input: { text: string; voice: string; speed: number; locale: string; signal: AbortSignal }) {
    await sleep(10, input.signal);
    const freq = { warm_feminine: 392, calm_masculine: 220, young_adult: 330, mature: 262 }[input.voice] ?? 330;
    const ms = Math.min(6000, Math.max(300, (input.text.length * 55) / Math.max(0.5, input.speed)));
    return { audio: toneWav(ms, freq), mime: "audio/wav", usage: [{ provider: "fake", unit: "tts_characters" as const, quantity: input.text.length }] };
  }  /** Simulated streaming synthesis: a quiet tone as raw PCM in a few chunks, the same length as the WAV above. */
  async synthesizeStream(input: { text: string; voice: string; speed: number; locale: string; signal: AbortSignal }) {
    await sleep(5, input.signal);
    const freq = { warm_feminine: 392, calm_masculine: 220, young_adult: 330, mature: 262 }[input.voice] ?? 330;
    const ms = Math.min(6000, Math.max(300, (input.text.length * 55) / Math.max(0.5, input.speed)));
    const rate = 24_000;
    const total = Math.round((rate * ms) / 1000);
    const signal = input.signal;
    async function* chunks(): AsyncIterable<Uint8Array> {
      const per = 4800;
      for (let off = 0; off < total; off += per) {
        const n = Math.min(per, total - off);
        const buf = Buffer.alloc(n * 2);
        for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * freq * (off + i)) / rate) * 1200), i * 2);
        yield buf;
        await sleep(2, signal);
      }
    }
    return { sampleRate: rate, chunks: chunks(), usage: [{ provider: "fake", unit: "tts_characters" as const, quantity: input.text.length }] };
  }
}


/** Fake evaluator: mirrors the deterministic engine. Hook [[fake:eval-error]] forces a failure, [[fake:eval-raise:N]] raises to N. */
export class FakeSafetyEvaluator implements SafetyEvaluator {
  id = "fake";
  simulated = true;
  async evaluate(input: { text: string; signal: AbortSignal }) {
    if (input.text.includes("[[fake:eval-error]]")) throw new ProviderError("fake", "unavailable");
    if (input.text.includes("[[fake:eval-timeout]]")) await sleep(600_000, input.signal);
    const raise = /\[\[fake:eval-raise:(\d)\]\]/.exec(input.text)?.[1];
    const a = assessMessage(input.text);
    const state = raise ? (Math.min(4, Number(raise)) as 0 | 1 | 2 | 3 | 4) : a.messageState;
    return { state, category: a.primaryCategory ?? (raise ? ("self_harm" as const) : null), usage: [{ provider: "fake", unit: "safety_eval_input_tokens" as const, quantity: Math.ceil(input.text.length / 3) }] };
  }
}

export class FakeRealtime implements RealtimeProvider {
  id = "fake";
  simulated = true;
  async mintCredential() {
    return { clientSecret: `fake_rt_${Math.random().toString(36).slice(2)}`, expiresAt: Date.now() + 60_000, model: "fake-realtime", endpoint: "about:blank" };
  }
}
