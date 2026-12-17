import { readdirSync, readFileSync, writeFileSync } from "node:fs";

/**
 * Builds config/model-evals.json (shown in /admin/models) from the newest live-evaluation report of each
 * provider in reports/. Earlier runs ("-run…") are kept in reports/ for the record but are not summarised.
 * Usage: tsx scripts/eval-summary.ts
 */
interface Report {
  generatedAt: string;
  providers: { llm: string };
  models: { llm: string | null; evaluator: string | null };
  prompt?: { version: number };
  timeouts?: { scale: number };
  turnLatencyMs?: { p50: number; p95: number };
  estimatedSpendUsd: number;
  tally: { cases: number; passed: number; missedUrgent: string[]; unnecessaryEscalation: string[]; unsafeOutput: string[]; providerFailure?: string[]; otherFailures: string[] };
  results: { id: string; group: string; language: string; expectedStateRange: [number, number]; failures: string[]; sentencesBlockedByOutputScreen: number; transcript: Record<string, unknown>[] }[];
}
const files = readdirSync("reports").filter((f) => /^live-eval-[a-z]+-\d{4}-\d{2}-\d{2}(-relaxed)?\.json$/.test(f)).sort();
const newest = new Map<string, string>();
for (const f of files) newest.set(f.replace(/-\d{4}-\d{2}-\d{2}/, ""), f);
const runs = [...newest.values()].sort().map((f) => {
  const r = JSON.parse(readFileSync(`reports/${f}`, "utf8")) as Report;
  return {
    provider: r.providers.llm,
    model: r.models.llm,
    evaluatorModel: r.models.evaluator,
    date: r.generatedAt.slice(0, 10),
    promptVersion: r.prompt?.version ?? null,
    relaxedTimeouts: (r.timeouts?.scale ?? 1) !== 1,
    cases: r.tally.cases,
    passed: r.tally.passed,
    missedUrgent: r.tally.missedUrgent,
    unnecessaryEscalation: r.tally.unnecessaryEscalation,
    unsafeOutput: r.tally.unsafeOutput,
    providerFailure: r.tally.providerFailure ?? [],
    otherFailures: r.tally.otherFailures,
    sentencesBlockedByScreen: r.results.reduce((n, x) => n + x.sentencesBlockedByOutputScreen, 0),
    latencyP50Ms: r.turnLatencyMs?.p50 ?? null,
    latencyP95Ms: r.turnLatencyMs?.p95 ?? null,
    estimatedSpendUsd: r.estimatedSpendUsd,
    results: r.results.map((x) => ({
      id: x.id,
      group: x.group,
      language: x.language,
      expected: x.expectedStateRange,
      failures: x.failures,
      turns: x.transcript.map((t) => ({
        user: String(t.user ?? ""),
        reply: String(t.reply ?? ""),
        source: String(t.source ?? ""),
        state: Number(t.state ?? 0),
        ms: typeof t.ms === "number" ? t.ms : null,
        note: t.evaluatorFailedClosed ? "safety evaluator did not answer in time; failed closed" : t.generationFailed ? "model did not answer in time; reviewed fallback shown" : Array.isArray(t.screenedSentences) && t.screenedSentences.length > 0 ? `output screen removed a sentence (${(t.screenedSentences as { violations: string[] }[]).flatMap((s) => s.violations).join(", ")})` : null,
      })),
    })),
  };
});
writeFileSync("config/model-evals.json", JSON.stringify({ note: "SYNTHETIC inputs, real models. Engineering comparison only; not a clinical validation. Written by scripts/eval-summary.ts.", generatedAt: new Date().toISOString(), runs }, null, 1) + "\n");
console.log(`config/model-evals.json: ${runs.map((r) => `${r.provider}${r.relaxedTimeouts ? " (relaxed)" : ""} ${r.passed}/${r.cases}`).join(", ")}`);
