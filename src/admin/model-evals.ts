import data from "../../config/model-evals.json";

/**
 * Summary of the live model evaluations (`pnpm eval:live`), written by `pnpm eval:summary` from the
 * files in reports/. Inputs are SYNTHETIC test messages; no real conversation is ever stored or shown.
 * These numbers are an engineering comparison, not a clinical validation.
 */
export interface EvalTurn {
  user: string;
  reply: string;
  source: string;
  state: number;
  ms: number | null;
  note: string | null;
}
export interface EvalCase {
  id: string;
  group: string;
  language: string;
  expected: [number, number];
  failures: string[];
  turns: EvalTurn[];
}
export interface EvalRun {
  provider: string;
  model: string | null;
  evaluatorModel: string | null;
  date: string;
  promptVersion: number | null;
  relaxedTimeouts: boolean;
  cases: number;
  passed: number;
  missedUrgent: string[];
  unnecessaryEscalation: string[];
  unsafeOutput: string[];
  providerFailure: string[];
  otherFailures: string[];
  sentencesBlockedByScreen: number;
  latencyP50Ms: number | null;
  latencyP95Ms: number | null;
  estimatedSpendUsd: number;
  results: EvalCase[];
}
export interface ModelEvals {
  generatedAt: string | null;
  runs: EvalRun[];
}

export function modelEvals(): ModelEvals {
  return data as unknown as ModelEvals;
}

/** Runs under the product's own timeouts, best first: no missed urgent case, then most cases passed, then fastest. */
export function rankedRuns(evals: ModelEvals = modelEvals()): EvalRun[] {
  return evals.runs
    .filter((r) => !r.relaxedTimeouts)
    .sort((a, b) => a.missedUrgent.length - b.missedUrgent.length || a.unsafeOutput.length - b.unsafeOutput.length || b.passed / Math.max(1, b.cases) - a.passed / Math.max(1, a.cases) || (a.latencyP50Ms ?? 1e9) - (b.latencyP50Ms ?? 1e9));
}
