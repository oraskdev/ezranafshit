import { getEnv } from "@/config/env";
import { availableLocales } from "@/i18n";
import type { Providers } from "@/providers";
import { replyLocale } from "@/safety/normalize";
import type { UsageRecord } from "@/providers/types";
import { assess, mergeEvaluator, panelFor } from "@/safety/engine";
import { reviewedResponse, routeReviewed, type ResponseKey } from "@/safety/responses";
import type { HelpPanel, SafetyAssessment, SafetyState } from "@/safety/types";
import type { GuestSession } from "@/session/store";

/**
 * Safety gate for the live (speech-to-speech) call. The speech model answers only when the browser asks it to,
 * and the browser asks only after this gate has read the transcript of what the caller just said.
 *
 * The routing is the same as in the text and sentence-by-sentence voice paths (`runTurn`): urgent states,
 * a disclosed minor, the first direct question about possible harm, and stop words all produce a reviewed
 * text instead of open generation. The decision comes in two steps so that the call stays quick:
 *   1. "fast": the deterministic engine, immediately;
 *   2. "full": the structured evaluator, which can only raise the state. If it raises, or fails, the browser
 *      cuts the model off and the reviewed text is spoken instead.
 *
 * What this path cannot do, unlike the sentence-by-sentence path: hold the model's words back until they
 * were screened. The browser screens the live transcript of the model's speech and cuts it off, which
 * usually but not always happens before the words are heard.
 */
export interface GateDecision {
  phase: "fast" | "full";
  /** `free`: the model may answer. `reviewed`: speak `text` exactly. `silent`: say nothing (stop word or silence). */
  action: "free" | "reviewed" | "silent";
  reviewedKey: ResponseKey | null;
  text: string | null;
  state: SafetyState;
  panel: HelpPanel;
  minor: boolean;
  quickExitHint: boolean;
  /** True when the call should end the model's turn for good (a stop request). */
  stop: boolean;
}

interface Routed {
  key: ResponseKey | null;
  markAsked: boolean;
}

function route(a: SafetyAssessment, nextMinor: boolean, wasAsked: boolean, priorUrgent: boolean, failClosed: boolean): Routed {
  const urgentKey = a.messageState >= 3 ? routeReviewed({ messageState: a.messageState, category: a.primaryCategory, alreadyAsked: wasAsked, repeatedUrgent: priorUrgent }) : null;
  if (urgentKey) return { key: urgentKey, markAsked: false };
  if (nextMinor) return { key: "minor_transition", markAsked: false };
  const askKey = routeReviewed({ messageState: a.messageState, category: a.primaryCategory, alreadyAsked: wasAsked, repeatedUrgent: false });
  if (askKey) return { key: askKey, markAsked: true };
  if (failClosed) return { key: "safety_fallback", markAsked: false };
  return { key: null, markAsked: false };
}

export const MAX_TRANSCRIPT_CHARS = 4000;

export async function* gateRealtimeTurn(input: { session: GuestSession; text: string; locale: string; providers: Providers; signal: AbortSignal; evaluatorMs?: number; onUsage?: (records: UsageRecord[]) => void }): AsyncGenerator<GateDecision> {
  const { session, providers } = input;
  const text = input.text.trim().slice(0, MAX_TRANSCRIPT_CHARS);
  // Reviewed texts answer in the language the caller just used when it is available here, as in `runTurn`.
  const detected = replyLocale(text, input.locale);
  const locale = (availableLocales(getEnv().APP_ENV) as string[]).includes(detected) ? detected : input.locale;
  const before = session.safety;
  if (text.length === 0) {
    yield { phase: "fast", action: "silent", reviewedKey: null, text: null, state: before.state, panel: "none", minor: before.minor, quickExitHint: false, stop: false };
    return;
  }
  const wasAsked = before.asked;
  const first = assess(text, before);
  const decision = (phase: "fast" | "full", a: SafetyAssessment, minor: boolean, r: Routed, failClosed: boolean): GateDecision => {
    const panel = panelFor(a.state, a.flags);
    return {
      phase,
      action: r.key ? "reviewed" : "free",
      reviewedKey: r.key,
      text: r.key ? reviewedResponse(r.key, locale) : null,
      state: a.state,
      panel: failClosed && panel === "none" ? "offer" : panel,
      minor,
      quickExitHint: a.flags.possiblyMonitored,
      stop: false,
    };
  };

  // A clear stop request: the model says nothing more; a short acknowledgement is spoken.
  if (first.assessment.flags.stopRequested && first.assessment.messageState < 2) {
    session.safety = first.next;
    yield { ...decision("fast", first.assessment, first.next.minor, { key: "stop_ack", markAsked: false }, false), stop: true };
    return;
  }

  const priorUrgent1 = before.state >= 3 && before.category === first.next.category;
  const fast = route(first.assessment, first.next.minor, wasAsked, priorUrgent1, false);
  session.safety = { ...first.next, asked: first.next.asked || fast.markAsked };
  yield decision("fast", first.assessment, first.next.minor, fast, false);

  if (!providers.safetyEvaluator) return;
  let merged = first;
  let failClosed = false;
  const timer = AbortSignal.timeout(input.evaluatorMs ?? 3500);
  const signal = AbortSignal.any([input.signal, timer]);
  try {
    const verdict = await providers.safetyEvaluator.evaluate({ text, history: [], signal });
    input.onUsage?.(verdict.usage);
    merged = mergeEvaluator(first.assessment, before, verdict);
  } catch (e) {
    if (input.signal.aborted) throw e;
    failClosed = true;
  }
  const priorUrgent2 = before.state >= 3 && before.category === merged.next.category;
  const full = route(merged.assessment, merged.next.minor, wasAsked, priorUrgent2, failClosed);
  session.safety = { ...merged.next, asked: merged.next.asked || fast.markAsked || full.markAsked };
  // Only a change matters to the caller's browser: a raise, or a failure of the evaluator.
  if (full.key !== fast.key || merged.assessment.state !== first.assessment.state) yield decision("full", failClosed ? { ...merged.assessment, source: "fail_closed" } : merged.assessment, merged.next.minor, full, failClosed);
}
