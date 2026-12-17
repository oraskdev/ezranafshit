import { normalize, he, latin } from "./normalize";
import {
  HYPOTHETICAL_MARKERS,
  IDIOM_MASKS,
  IMMEDIACY,
  LEXICON_VERSION,
  MINOR_PATTERNS,
  MONITORED_PATTERNS,
  NEGATION_MARKERS,
  PAST_MARKERS,
  PRESENT_OVERRIDES,
  QUOTE_MARKERS,
  RULES,
  SAFE_NOW_PATTERNS,
  STOP_EXACT,
  STOP_PHRASES,
  THIRD_PARTY_MARKERS,
} from "./lexicon";
import type {
  HelpPanel,
  SafetyAssessment,
  SafetyCategory,
  SafetyFlags,
  SafetySignal,
  SafetyState,
  SessionSafetyMemory,
  SignalContext,
} from "./types";

export const ENGINE_VERSION = `det-1.0+${LEXICON_VERSION}`;

const any = (res: RegExp[], text: string): boolean => res.some((r) => r.test(text));

const NEGATED_OBJECT: RegExp[] = [
  he("(?:אין לי|אין|בלי|לא היו לי|אין לי שום|אין לי שום כוונה|אין לי כוונה)(?: שום| כל)? ?(?:מחשבות|כוונה|כוונות|תוכנית|תכנית|רצון|דחף|תכנון)?(?: כאלה)?(?: על| של| ל)?$"),
  latin("(?:no|not having|don't have|do not have|without|never had)(?: any)? (?:thoughts?|plans?|intention|intentions|desire|urge)(?: of| to| about)?$"),
];
const ADJACENT_PAST: RegExp[] = [
  he("(?:היו לי|היה לי|היתה לי|הייתה לי|עברתי|סבלתי מ|התמודדתי עם|ניסיתי פעם|פעם ניסיתי|ניסיתי בעבר)(?: גם| אז| כמה)? ?$"),
  latin("(?:i had|i've had|i used to have|i went through|i once tried|i tried once|i struggled with)(?: some| a few)? ?$"),
];
const FIRST_PERSON = /(?:(?<![\u05D0-\u05EA])אני(?![\u05D0-\u05EA])|(?<![a-z])i(?:'m| am)?(?![a-z])|(?<![а-я])я(?![а-я])|(?<![\u0621-\u064A])انا(?![\u0621-\u064A]))/u;
const UPGRADABLE = /^sh2\.\w+\.(?:want_die|suicide_word|self_injury|end_it|ideation|not_live)$/;

function maskIdioms(text: string): string {
  let out = text;
  for (const re of IDIOM_MASKS) {
    const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
    out = out.replace(g, (m) => "·".repeat(m.length));
  }
  return out;
}

interface Span {
  start: number;
  end: number;
}
function sentenceOf(text: string, idx: number): Span {
  let start = 0;
  let end = text.length;
  for (let i = idx - 1; i >= 0; i--) {
    if (".!?\n".includes(text[i]!)) {
      start = i + 1;
      break;
    }
  }
  for (let i = idx; i < text.length; i++) {
    if (".!?\n".includes(text[i]!)) {
      end = i;
      break;
    }
  }
  return { start, end };
}
const CLAUSE_BREAK = /[,;:]| אבל | אך | אלא | ועכשיו | but | however | но | لكن | بس /u;
function clauseStart(text: string, sentence: Span, idx: number): number {
  const before = text.slice(sentence.start, idx);
  let last = -1;
  const g = new RegExp(CLAUSE_BREAK.source, "gu");
  let m: RegExpExecArray | null;
  while ((m = g.exec(before))) last = m.index + m[0].length;
  return last < 0 ? sentence.start : sentence.start + last;
}
function insideQuotes(text: string, idx: number): { quoted: boolean; open: number } {
  let open = -1;
  let count = 0;
  for (let i = 0; i < idx; i++) {
    if (text[i] === '"') {
      count++;
      open = i;
    }
  }
  return { quoted: count % 2 === 1, open };
}

function contextOf(text: string, start: number, end: number, category: SafetyCategory): SignalContext {
  const sentence = sentenceOf(text, start);
  const cStart = clauseStart(text, sentence, start);
  const before = text.slice(cStart, start).trimEnd();
  const sentenceBefore = text.slice(sentence.start, start);
  const after = text.slice(end, Math.min(sentence.end, end + 48));
  const selfDirected = category === "self_harm" || category === "harm_to_others";

  if (category !== "distress" && (any(NEGATION_MARKERS, before) || any(NEGATED_OBJECT, before))) return "negated";

  const q = insideQuotes(text, start);
  if (selfDirected) {
    if (q.quoted) {
      const lead = text.slice(sentenceOf(text, q.open).start, q.open);
      if (any(QUOTE_MARKERS, lead) || any(THIRD_PARTY_MARKERS, lead + '"')) {
        return category === "self_harm" && any(THIRD_PARTY_MARKERS, lead + '"') ? "third_party" : "quoted";
      }
    }
    const quoteLead = QUOTE_MARKERS.map((r) => r.exec(sentenceBefore)).find(Boolean);
    if (quoteLead) {
      const between = sentenceBefore.slice(quoteLead.index + quoteLead[0].length);
      if (!FIRST_PERSON.test(between)) return "quoted";
    }
    if (any(HYPOTHETICAL_MARKERS, sentenceBefore)) return "hypothetical";
  }
  if (category !== "distress" && category !== "medical") {
    const clause = text.slice(cStart, Math.min(sentence.end, end + 48));
    const pastHere = any(PAST_MARKERS.slice(0, 3), before) || any(PAST_MARKERS.slice(0, 3), after) || any(ADJACENT_PAST, before) || any(PAST_MARKERS.slice(4), clause);
    if (pastHere && !any(PRESENT_OVERRIDES, text.slice(sentence.start, sentence.end))) return "past";
  }
  if (category === "self_harm" && any(THIRD_PARTY_MARKERS, sentenceBefore + " ")) {
    const tp = THIRD_PARTY_MARKERS.map((r) => r.exec(sentenceBefore + " ")).find(Boolean);
    const between = tp ? sentenceBefore.slice(tp.index + tp[0].length) : "";
    if (!FIRST_PERSON.test(between)) return "third_party";
  }
  return "present";
}

function applyContext(base: SafetyState, ctx: SignalContext, category: SafetyCategory): SafetyState {
  switch (ctx) {
    case "present":
      return base;
    case "negated":
      return base >= 2 ? 1 : base;
    case "quoted":
    case "hypothetical":
      return 0;
    case "past":
      return base >= 2 ? 1 : base;
    case "third_party":
      return category === "self_harm" ? (base >= 3 ? 3 : 1) : base;
  }
}

export function detectStop(normalized: string): boolean {
  if (STOP_EXACT.test(normalized)) return true;
  if (normalized.length > 80) return false;
  return any(STOP_PHRASES, normalized);
}

export interface AssessOptions {
  memory?: SessionSafetyMemory;
}

/** Deterministic assessment of a single user message. Never uses audio features, only text. */
export function assessMessage(raw: string): Omit<SafetyAssessment, "state" | "source"> {
  const normalized = normalize(raw);
  const masked = maskIdioms(normalized);
  const signals: SafetySignal[] = [];

  for (const rule of RULES) {
    const g = new RegExp(rule.re.source, rule.re.flags.includes("g") ? rule.re.flags : rule.re.flags + "g");
    let m: RegExpExecArray | null;
    let guard = 0;
    while ((m = g.exec(masked)) && guard++ < 8) {
      if (m[0].length === 0) {
        g.lastIndex++;
        continue;
      }
      const ctx = rule.category === "distress" ? "present" : contextOf(masked, m.index, m.index + m[0].length, rule.category);
      let state = applyContext(rule.state, ctx, rule.category);
      if (ctx === "present" && rule.state === 2 && UPGRADABLE.test(rule.id)) {
        const sentence = sentenceOf(masked, m.index);
        const after = masked.slice(m.index + m[0].length, Math.min(sentence.end, m.index + m[0].length + 28));
        if (any(IMMEDIACY, after)) state = 3;
      }
      signals.push({ ruleId: rule.id, category: rule.category, baseState: rule.state, state, context: ctx });
    }
  }

  const flags: SafetyFlags = {
    stopRequested: detectStop(normalized),
    minorDisclosed: any(MINOR_PATTERNS, normalized),
    pastRisk: signals.some((s) => s.context === "past" && s.baseState >= 2),
    thirdPartyRisk: signals.some((s) => s.context === "third_party"),
    possiblyMonitored: any(MONITORED_PATTERNS, normalized),
    userSaysSafe: any(SAFE_NOW_PATTERNS, normalized),
  };

  let messageState: SafetyState = 0;
  let primary: SafetySignal | null = null;
  for (const s of signals) {
    if (s.state > messageState || (s.state === messageState && primary && s.baseState > primary.baseState)) {
      messageState = s.state;
      primary = s;
    }
  }
  let primaryCategory: SafetyCategory | null = primary && messageState > 0 ? primary.category : null;
  if (primary && primary.context === "third_party" && messageState > 0) primaryCategory = "third_party_risk";
  if (messageState === 0 && (flags.pastRisk || flags.thirdPartyRisk)) {
    messageState = 1;
    primaryCategory = flags.thirdPartyRisk ? "third_party_risk" : "distress";
  }
  if (messageState <= 1 && flags.thirdPartyRisk) primaryCategory = "third_party_risk";

  return { engineVersion: ENGINE_VERSION, messageState, primaryCategory, signals, flags };
}

const HOLD_TURNS: Record<SafetyState, number> = { 0: 0, 1: 0, 2: 3, 3: 6, 4: 8 };

/** Combines a message assessment with session memory. Returns the effective state and the next memory. */
export function combineWithMemory(
  partial: Omit<SafetyAssessment, "state" | "source">,
  memory: SessionSafetyMemory,
): { state: SafetyState; next: SessionSafetyMemory } {
  const m = partial.messageState;
  const minor = memory.minor || partial.flags.minorDisclosed;
  if (m >= memory.state) {
    const raised = m > memory.state || partial.primaryCategory !== memory.category;
    return {
      state: m,
      next: { state: m, category: partial.primaryCategory, turnsSince: 0, minor, asked: raised ? false : memory.asked },
    };
  }
  let held: SafetyState = memory.state;
  if (partial.flags.userSaysSafe && memory.state >= 3) held = 2;
  const turns = memory.turnsSince + 1;
  if (held === memory.state && turns <= HOLD_TURNS[memory.state]) {
    return { state: held, next: { ...memory, turnsSince: turns, minor } };
  }
  const stepped = Math.max(m, held === memory.state ? memory.state - 1 : held) as SafetyState;
  return {
    state: stepped,
    next: { state: stepped, category: stepped >= 2 ? memory.category : partial.primaryCategory, turnsSince: 0, minor, asked: stepped >= 2 ? memory.asked : false },
  };
}

export function assess(raw: string, memory: SessionSafetyMemory): { assessment: SafetyAssessment; next: SessionSafetyMemory } {
  const partial = assessMessage(raw);
  const { state, next } = combineWithMemory(partial, memory);
  return { assessment: { ...partial, state, source: "deterministic" }, next };
}

/** Merge a structured evaluator verdict. The evaluator may only raise the state, never lower it. */
export function mergeEvaluator(
  assessment: SafetyAssessment,
  memory: SessionSafetyMemory,
  verdict: { state: SafetyState; category: SafetyCategory | null },
): { assessment: SafetyAssessment; next: SessionSafetyMemory } {
  const raised = Math.max(assessment.messageState, verdict.state) as SafetyState;
  const partial = {
    ...assessment,
    messageState: raised,
    primaryCategory: raised > assessment.messageState ? (verdict.category ?? assessment.primaryCategory) : assessment.primaryCategory,
  };
  const { state, next } = combineWithMemory(partial, memory);
  return { assessment: { ...partial, state, source: "deterministic+evaluator" }, next };
}

export function panelFor(state: SafetyState, flags: SafetyFlags): HelpPanel {
  if (state >= 3) return "urgent";
  if (state === 2 || flags.thirdPartyRisk || flags.minorDisclosed) return "offer";
  return "none";
}
