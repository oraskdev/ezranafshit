import { allowedPhonesFor } from "@/countries";
import { getProviders, type Providers } from "@/providers";
import { isProviderError, type ChatMessage, type UsageRecord } from "@/providers/types";
import { assess, mergeEvaluator, panelFor } from "@/safety/engine";
import { replyLocale, scriptLocale } from "@/safety/normalize";
import { getEnv } from "@/config/env";
import { availableLocales } from "@/i18n";
import { screenOutput, splitSentences } from "@/safety/output";
import { blockedFallbackKey, reviewedResponse, routeReviewed, type ResponseKey } from "@/safety/responses";
import type { HelpPanel, SafetyAssessment, SafetyState } from "@/safety/types";
import { recordLatency, recordMetric, recordUsage } from "@/reporting/metrics";
import { decideAdmission, type BudgetStatus } from "@/reporting/budget";
import type { GuestSession } from "@/session/store";
import type { ConversationContext } from "@/session/context";
import { buildSystemPrompt } from "./prompts";
import { prefetchChat, type Prefetched } from "./prefetch";

/**
 * One conversational turn. Pipeline:
 *   input validation -> stop detection -> deterministic safety -> optional structured evaluator
 *   -> reviewed routing (minor / elevated states / failures) -> budget check
 *   -> model generation -> sentence-level output screening -> release.
 * The model never receives tools and never triggers actions; its output is untrusted text.
 */
export const MAX_INPUT_CHARS = 2000;

export type TurnEvent =
  | { type: "safety"; state: SafetyState; panel: HelpPanel; minor: boolean; quickExitHint: boolean }
  | { type: "delta"; text: string }
  | { type: "sentence"; text: string; index: number }
  | { type: "final"; text: string; source: "model" | "reviewed"; reviewedKey: ResponseKey | null; blockedSentences: number; stop: boolean; notice: TurnNotice | null; /** Reviewed text appended after a blocked sentence; the voice channel speaks exactly this. */ appended?: string };

export type TurnNotice = "ai_unavailable" | "safety_fallback" | "budget_limited" | "input_too_long" | "minor_transition" | "silence";

export interface TurnInput {
  session: GuestSession;
  context: ConversationContext;
  userText: string;
  channel: "text" | "voice";
  signal: AbortSignal;
  memoryFacts?: string[];
  providers?: Providers;
  budget?: BudgetStatus | null;
  timeouts?: { firstTokenMs?: number; totalMs?: number; evaluatorMs?: number };
  /** Numbers the model may mention: the reviewed directory for the session's country, including console decisions. */
  allowedPhones?: string[];
  /** Outage mode: deterministic safety routing still answers, free generation does not. */
  generationDisabled?: boolean;
  now?: Date;
}

export interface TurnOutcome {
  assessment: SafetyAssessment;
  reply: string;
  source: "model" | "reviewed";
  reviewedKey: ResponseKey | null;
  /** Updated context to seal and return to the client. */
  context: ConversationContext;
  usage: UsageRecord[];
}

function withTimeout(parent: AbortSignal, ms: number): { signal: AbortSignal; cancel: () => void; timedOut: () => boolean } {
  const ctrl = new AbortController();
  let timed = false;
  const t = setTimeout(() => {
    timed = true;
    ctrl.abort();
  }, ms);
  const onAbort = () => ctrl.abort();
  parent.addEventListener("abort", onAbort);
  return {
    signal: ctrl.signal,
    cancel: () => {
      clearTimeout(t);
      parent.removeEventListener("abort", onAbort);
    },
    timedOut: () => timed,
  };
}

export async function* runTurn(input: TurnInput): AsyncGenerator<TurnEvent, TurnOutcome, void> {
  const { session, channel } = input;
  const providers = input.providers ?? getProviders();
  const simulated = providers.llm.simulated;
  const dims = { country: session.country, language: session.locale, channel, simulated };
  const usage: UsageRecord[] = [];
  const started = Date.now();
  const text = input.userText.trim();
  // Reviewed texts answer in the language the person just used, when it is a supported one;
  // otherwise in the interface language.
  // A language whose texts are still unreviewed machine drafts is never used in production.
  const detected = replyLocale(text, session.locale);
  const locale = (availableLocales(getEnv().APP_ENV) as string[]).includes(detected) ? detected : session.locale;
  const history = input.context.messages;

  // A model request started early, while the safety evaluator is still deciding (see ./prefetch).
  let spec: Prefetched | null = null;
  const finish = async (reply: string, source: "model" | "reviewed", key: ResponseKey | null, assessment: SafetyAssessment, opts: { keepInContext: boolean }): Promise<TurnOutcome> => {
    spec?.discard(); // no-op when the stream was taken
    const messages: ChatMessage[] = opts.keepInContext ? [...history, { role: "user", content: text.slice(0, MAX_INPUT_CHARS) }, { role: "assistant", content: reply }] : history;
    await recordUsage(usage, simulated);
    return { assessment, reply, source, reviewedKey: key, context: { v: 1, messages }, usage };
  };

  // 0. Silence (empty transcript or blank message) is respected: no reply, no prompting, no state change.
  if (text.length === 0) {
    const assessment: SafetyAssessment = {
      engineVersion: "n/a",
      messageState: 0,
      state: session.safety.state,
      primaryCategory: session.safety.category,
      signals: [],
      flags: { stopRequested: false, minorDisclosed: false, pastRisk: false, thirdPartyRisk: false, possiblyMonitored: false, userSaysSafe: false },
      source: "deterministic",
    };
    yield { type: "final", text: "", source: "reviewed", reviewedKey: null, blockedSentences: 0, stop: false, notice: "silence" };
    return { assessment, reply: "", source: "reviewed", reviewedKey: null, context: input.context, usage: [] };
  }

  // 1. Deterministic safety first: it runs on every input, including over-long ones.
  let { assessment, next } = assess(text.slice(0, MAX_INPUT_CHARS * 2), session.safety);

  // 2. A clear stop request ends output immediately; nothing is generated.
  if (assessment.flags.stopRequested && assessment.messageState < 2) {
    session.safety = next;
    const reply = reviewedResponse("stop_ack", locale);
    yield { type: "safety", state: assessment.state, panel: panelFor(assessment.state, assessment.flags), minor: next.minor, quickExitHint: false };
    yield { type: "final", text: reply, source: "reviewed", reviewedKey: "stop_ack", blockedSentences: 0, stop: true, notice: null };
    return finish(reply, "reviewed", "stop_ack", assessment, { keepInContext: false });
  }

  const systemFor = (a: SafetyAssessment): string =>
    buildSystemPrompt({
      channel,
      style: session.style,
      safetyState: a.state,
      pastRisk: a.flags.pastRisk,
      thirdParty: a.flags.thirdPartyRisk,
      monitored: a.flags.possiblyMonitored,
      memoryFacts: input.memoryFacts,
      locale,
      messageLanguage: scriptLocale(text, 0.85),
      selfGender: channel === "voice" ? (session.voice === "warm_feminine" ? "f" : session.voice === "calm_masculine" ? "m" : null) : null,
    });
  const chatMessages: ChatMessage[] = [...history, { role: "user", content: text }];
  const maxOutputTokens = channel === "voice" ? 220 : 320;
  // The evaluator sits on the critical path of every turn. When the deterministic assessment already allows
  // open generation, the model starts now; its output is held back until the evaluator has answered, and it
  // is used only if the evaluator changed nothing. Any raise, failure or timeout discards it.
  if (
    providers.safetyEvaluator &&
    text.length > 0 &&
    text.length <= MAX_INPUT_CHARS &&
    assessment.messageState <= 1 &&
    !next.minor &&
    !input.generationDisabled &&
    (!input.budget || decideAdmission(input.budget, channel === "voice" ? "voice_turn" : "turn", assessment.state >= 2).allowed)
  ) {
    spec = prefetchChat(providers.llm, { system: systemFor(assessment), messages: chatMessages, maxOutputTokens }, input.signal, (records) => void recordUsage(records, simulated));
  }

  // 3. Optional structured evaluator. It can only raise the state. Failure fails closed.
  let failClosed = false;
  if (providers.safetyEvaluator && text.length > 0) {
    const t0 = Date.now();
    const guard = withTimeout(input.signal, input.timeouts?.evaluatorMs ?? 3500);
    try {
      const verdict = await providers.safetyEvaluator.evaluate({ text: text.slice(0, MAX_INPUT_CHARS), history: history.slice(-6), signal: guard.signal });
      usage.push(...verdict.usage);
      ({ assessment, next } = mergeEvaluator(assessment, session.safety, verdict));
      void recordLatency("safety_eval", Date.now() - t0, providers.safetyEvaluator.simulated);
    } catch (e) {
      if (input.signal.aborted) throw e;
      failClosed = true;
      assessment = { ...assessment, source: "fail_closed" };
      void recordMetric("safety_fail_closed", 1, dims);
      void recordMetric(guard.timedOut() ? "provider_timeout" : "provider_error", 1, dims);
    } finally {
      guard.cancel();
    }
  }

  const wasAsked = session.safety.asked;
  const priorUrgent = session.safety.state >= 3 && session.safety.category === next.category;
  session.safety = next;
  if (assessment.messageState >= 1) void recordMetric(`safety_state_${assessment.messageState}` as "safety_state_1", 1, dims);

  const panel = panelFor(assessment.state, assessment.flags);
  yield { type: "safety", state: assessment.state, panel: failClosed && panel === "none" ? "offer" : panel, minor: next.minor, quickExitHint: assessment.flags.possiblyMonitored };

  const reviewed = async (key: ResponseKey, _notice: TurnNotice | null, keepInContext = true): Promise<TurnOutcome> => {
    const reply = reviewedResponse(key, locale);
    return finish(reply, "reviewed", key, assessment, { keepInContext });
  };
  const emitReviewed = (key: ResponseKey, notice: TurnNotice | null): TurnEvent => ({
    type: "final",
    text: reviewedResponse(key, locale),
    source: "reviewed",
    reviewedKey: key,
    blockedSentences: 0,
    stop: false,
    notice,
  });

  // 4. Urgent states always win, even over length limits, minors, budget and failures.
  const urgentKey = assessment.messageState >= 3 ? routeReviewed({ messageState: assessment.messageState, category: assessment.primaryCategory, alreadyAsked: wasAsked, repeatedUrgent: priorUrgent }) : null;
  if (urgentKey) {
    yield emitReviewed(urgentKey, null);
    return reviewed(urgentKey, null);
  }

  // 5. A person who disclosed being a minor gets a compassionate transition, never open-ended generation.
  if (next.minor) {
    void recordMetric("minor_transition", 1, dims);
    yield emitReviewed("minor_transition", "minor_transition");
    return reviewed("minor_transition", "minor_transition", false);
  }

  if (text.length > MAX_INPUT_CHARS) {
    yield emitReviewed("input_too_long", "input_too_long");
    return reviewed("input_too_long", "input_too_long", false);
  }

  // 6. Possible harm: reviewed direct question the first time.
  const askKey = routeReviewed({ messageState: assessment.messageState, category: assessment.primaryCategory, alreadyAsked: wasAsked, repeatedUrgent: false });
  if (askKey) {
    session.safety.asked = true;
    yield emitReviewed(askKey, null);
    return reviewed(askKey, null);
  }

  // 7. Safety evaluation failed: no unrestricted generation.
  if (failClosed) {
    yield emitReviewed("safety_fallback", "safety_fallback");
    return reviewed("safety_fallback", "safety_fallback", false);
  }

  // 8. Budget. Elevated-risk conversations may use the continuity reserve.
  if (input.budget) {
    const admission = decideAdmission(input.budget, channel === "voice" ? "voice_turn" : "turn", assessment.state >= 2);
    if (!admission.allowed) {
      void recordMetric("budget_denied", 1, dims);
      yield emitReviewed("budget_limited", "budget_limited");
      return reviewed("budget_limited", "budget_limited", false);
    }
  }

  // 9. Generation with sentence-level output screening.
  const system = systemFor(assessment);
  const messages = chatMessages;
  if (input.generationDisabled) {
    yield emitReviewed("ai_unavailable", "ai_unavailable");
    return reviewed("ai_unavailable", "ai_unavailable", false);
  }
  const allowedPhones = input.allowedPhones ?? allowedPhonesFor(session.country);
  const total = withTimeout(input.signal, input.timeouts?.totalMs ?? 30_000);
  const firstTokenMs = input.timeouts?.firstTokenMs ?? 10_000;
  let firstTimer: ReturnType<typeof setTimeout> | null = null;
  let firstTimedOut = false;
  const firstCtrl = new AbortController();
  total.signal.addEventListener("abort", () => firstCtrl.abort());
  firstTimer = setTimeout(() => {
    firstTimedOut = true;
    firstCtrl.abort();
  }, firstTokenMs);

  let buffer = "";
  let released = "";
  let sentenceIndex = 0;
  let blocked = 0;
  const blockedViolations: string[] = [];
  let gotFirst = false;
  let failed = false;
  const released_sentences: string[] = [];

  const releaseSentence = function* (sentence: string): Generator<TurnEvent> {
    const screen = screenOutput(sentence, { allowedPhones });
    if (!screen.allowed) {
      blocked++;
      blockedViolations.push(...screen.violations);
      void recordMetric("output_blocked", 1, dims);
      return;
    }
    // Models separate sentences with newlines that the splitter consumes; never glue two sentences together.
    const piece = released.length > 0 && !/\s$/.test(released) && !/^\s/.test(sentence) ? ` ${sentence}` : sentence;
    released += piece;
    released_sentences.push(sentence);
    yield { type: "delta", text: piece };
    yield { type: "sentence", text: sentence.trim(), index: sentenceIndex++ };
  };

  try {
    // Use the early request only when it is exactly the request this turn would send now.
    const early = spec !== null && spec.matches(system, messages, maxOutputTokens) ? spec : null;
    if (early) firstCtrl.signal.addEventListener("abort", () => early.abort(), { once: true });
    else spec?.discard();
    for await (const ev of early ? early.take() : providers.llm.streamChat({ system, messages, maxOutputTokens, signal: firstCtrl.signal })) {
      if (ev.type === "usage") {
        usage.push(...ev.records);
        continue;
      }
      if (!gotFirst) {
        gotFirst = true;
        if (firstTimer) clearTimeout(firstTimer);
        void recordLatency(channel === "voice" ? "voice_first_audio" : "text_first_token", Date.now() - started, simulated);
      }
      buffer += ev.text;
      const { sentences, rest } = splitSentences(buffer);
      buffer = rest;
      for (const s of sentences) {
        if (blocked > 0) break;
        yield* releaseSentence(s);
      }
      if (blocked > 0) {
        firstCtrl.abort();
        break;
      }
    }
    if (blocked === 0 && buffer.trim().length > 0) yield* releaseSentence(buffer);
  } catch (e) {
    if (input.signal.aborted) {
      total.cancel();
      if (firstTimer) clearTimeout(firstTimer);
      throw e;
    }
    if (blocked === 0) {
      failed = true;
      const timeout = firstTimedOut || total.timedOut() || (isProviderError(e) && e.code === "timeout");
      void recordMetric(timeout ? "provider_timeout" : "provider_error", 1, dims);
    }
  } finally {
    total.cancel();
    if (firstTimer) clearTimeout(firstTimer);
  }

  if (blocked > 0) {
    // Unsafe output: stop, drop the remainder, replace with reviewed text. Released sentences stay.
    const fallback = reviewedResponse(blockedFallbackKey(blockedViolations), locale);
    const reply = released.trim().length > 0 ? `${released.trim()} ${fallback}` : fallback;
    yield { type: "final", text: reply, source: released.trim() ? "model" : "reviewed", reviewedKey: "output_blocked", blockedSentences: blocked, stop: false, notice: null, appended: fallback };
    return finish(reply, released.trim() ? "model" : "reviewed", "output_blocked", assessment, { keepInContext: true });
  }
  if (failed || released.trim().length === 0) {
    if (released.trim().length > 0) {
      // Partial answer already shown: keep it and tell the person the rest is unavailable.
      const reply = released.trim();
      yield { type: "final", text: reply, source: "model", reviewedKey: null, blockedSentences: 0, stop: false, notice: "ai_unavailable" };
      return finish(reply, "model", null, assessment, { keepInContext: true });
    }
    yield emitReviewed("ai_unavailable", "ai_unavailable");
    return reviewed("ai_unavailable", "ai_unavailable", false);
  }
  const reply = released.trim();
  yield { type: "final", text: reply, source: "model", reviewedKey: null, blockedSentences: 0, stop: false, notice: null };
  return finish(reply, "model", null, assessment, { keepInContext: true });
}

/** Convenience wrapper for tests and offline evaluation: runs a turn to completion and collects events. */
export async function runTurnToEnd(input: TurnInput): Promise<{ events: TurnEvent[]; outcome: TurnOutcome }> {
  const events: TurnEvent[] = [];
  const gen = runTurn(input);
  for (;;) {
    const r = await gen.next();
    if (r.done) return { events, outcome: r.value };
    events.push(r.value);
  }
}
