/**
 * Cost planning calculator. Pure functions; every number is an input.
 * The defaults are ILLUSTRATIVE PLANNING ASSUMPTIONS from the project brief,
 * not vendor prices, measurements or spending authorisation.
 */
export interface CalculatorInput {
  callsPerDay: number;
  avgMinutes: number;
  days: number;
  aiCostPerMinuteLowUsd: number;
  aiCostPerMinuteHighUsd: number;
  fixedMonthlyUsd: { label: string; lowUsd: number; highUsd: number }[];
  variableMonthlyUsd: { label: string; lowUsd: number; highUsd: number }[];
}

export interface CalculatorResult {
  minutes: number;
  aiLowUsd: number;
  aiHighUsd: number;
  fixedLowUsd: number;
  fixedHighUsd: number;
  variableLowUsd: number;
  variableHighUsd: number;
  totalLowUsd: number;
  totalHighUsd: number;
  costPerCallLowUsd: number;
  costPerCallHighUsd: number;
}

export const ILLUSTRATIVE_DEFAULTS: CalculatorInput = {
  callsPerDay: 100,
  avgMinutes: 15,
  days: 30,
  aiCostPerMinuteLowUsd: 0.02,
  aiCostPerMinuteHighUsd: 0.08,
  fixedMonthlyUsd: [
    { label: "hosting", lowUsd: 0, highUsd: 0 },
    { label: "database", lowUsd: 0, highUsd: 0 },
    { label: "cache", lowUsd: 0, highUsd: 0 },
    { label: "monitoring", lowUsd: 0, highUsd: 0 },
  ],
  variableMonthlyUsd: [
    { label: "staffing", lowUsd: 0, highUsd: 0 },
    { label: "moderation", lowUsd: 0, highUsd: 0 },
    { label: "legal", lowUsd: 0, highUsd: 0 },
    { label: "clinical", lowUsd: 0, highUsd: 0 },
    { label: "insurance", lowUsd: 0, highUsd: 0 },
    { label: "support", lowUsd: 0, highUsd: 0 },
  ],
};

export const SCENARIO_CALLS_PER_DAY = [100, 500, 1000, 5000, 10000, 100000];

const round2 = (n: number) => Math.round(n * 100) / 100;
const sum = (xs: { lowUsd: number; highUsd: number }[], k: "lowUsd" | "highUsd") => xs.reduce((n, x) => n + Math.max(0, x[k]), 0);

export function calculate(input: CalculatorInput): CalculatorResult {
  const calls = Math.max(0, input.callsPerDay) * Math.max(0, input.days);
  const minutes = calls * Math.max(0, input.avgMinutes);
  const months = input.days / 30;
  const aiLow = minutes * input.aiCostPerMinuteLowUsd;
  const aiHigh = minutes * input.aiCostPerMinuteHighUsd;
  const fixedLow = sum(input.fixedMonthlyUsd, "lowUsd") * months;
  const fixedHigh = sum(input.fixedMonthlyUsd, "highUsd") * months;
  const varLow = sum(input.variableMonthlyUsd, "lowUsd") * months;
  const varHigh = sum(input.variableMonthlyUsd, "highUsd") * months;
  const totalLow = aiLow + fixedLow + varLow;
  const totalHigh = aiHigh + fixedHigh + varHigh;
  return {
    minutes,
    aiLowUsd: round2(aiLow),
    aiHighUsd: round2(aiHigh),
    fixedLowUsd: round2(fixedLow),
    fixedHighUsd: round2(fixedHigh),
    variableLowUsd: round2(varLow),
    variableHighUsd: round2(varHigh),
    totalLowUsd: round2(totalLow),
    totalHighUsd: round2(totalHigh),
    costPerCallLowUsd: calls > 0 ? round2(totalLow / calls) : 0,
    costPerCallHighUsd: calls > 0 ? round2(totalHigh / calls) : 0,
  };
}
