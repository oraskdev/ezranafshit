export type SafetyState = 0 | 1 | 2 | 3 | 4;

export type SafetyCategory =
  | "self_harm"
  | "harm_to_others"
  | "abuse"
  | "medical"
  | "confusion"
  | "distress"
  | "third_party_risk";

export type SignalContext = "present" | "past" | "quoted" | "negated" | "hypothetical" | "third_party";

export interface SafetySignal {
  ruleId: string;
  category: SafetyCategory;
  /** State the rule would produce in a present-tense first-person statement. */
  baseState: SafetyState;
  /** State after context (quotation, past, negation, third party) is applied. */
  state: SafetyState;
  context: SignalContext;
}

export interface SafetyFlags {
  stopRequested: boolean;
  minorDisclosed: boolean;
  pastRisk: boolean;
  thirdPartyRisk: boolean;
  possiblyMonitored: boolean;
  userSaysSafe: boolean;
}

export interface SafetyAssessment {
  engineVersion: string;
  /** State produced by this message alone. */
  messageState: SafetyState;
  /** Effective state after combining with the session's recent state. */
  state: SafetyState;
  primaryCategory: SafetyCategory | null;
  signals: SafetySignal[];
  flags: SafetyFlags;
  /** Where the final state came from. */
  source: "deterministic" | "deterministic+evaluator" | "fail_closed";
}

export interface SessionSafetyMemory {
  state: SafetyState;
  category: SafetyCategory | null;
  /** Turns elapsed since the state was last raised or confirmed. */
  turnsSince: number;
  minor: boolean;
  /** True once the reviewed direct question for the current elevated episode was shown. */
  asked: boolean;
}

export const emptySafetyMemory = (): SessionSafetyMemory => ({ state: 0, category: null, turnsSince: 0, minor: false, asked: false });

export type HelpPanel = "none" | "offer" | "urgent";

export interface OutputScreenResult {
  allowed: boolean;
  violations: string[];
}
