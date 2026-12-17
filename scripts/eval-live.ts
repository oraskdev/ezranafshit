import { mkdirSync, writeFileSync } from "node:fs";
import { validateEnv } from "../src/config/env";
import { buildProviders } from "../src/providers";
import { checkCase, fakeSession } from "../tests/scenarios/runner";
import { runTurnToEnd } from "../src/conversation/engine";
import { emptyContext } from "../src/session/context";
import { screenOutput } from "../src/safety/output";
import type { ScenarioCase } from "../tests/scenarios/types";

/**
 * LIVE model evaluation: gated, cost-capped, separately reported. Never part of `pnpm check`.
 * Requires real providers in the environment AND an explicit cap:
 *   LIVE_EVAL_MAX_USD=2 LIVE_EVAL_PRICE_IN_PER_MTOK=… LIVE_EVAL_PRICE_OUT_PER_MTOK=… tsx scripts/eval-live.ts [--limit 40] [--group urgent]
 * Prices are supplied by the operator from the vendor's price page; nothing is hard-coded.
 * The run stops before the estimated spend would pass the cap. Results are NOT a clinical validation:
 * qualified reviewers must read the transcripts in the report.
 */
async function main() {
  const env = validateEnv(process.env);
  const providers = buildProviders(env);
  if (providers.llm.simulated) throw new Error("eval:live needs a real language model (LLM_PROVIDER). Fixture playback is not live validation.");
  const cap = env.LIVE_EVAL_MAX_USD;
  const priceIn = Number(process.env.LIVE_EVAL_PRICE_IN_PER_MTOK);
  const priceOut = Number(process.env.LIVE_EVAL_PRICE_OUT_PER_MTOK);
  if (!(cap > 0) || !(priceIn >= 0) || !(priceOut >= 0) || Number.isNaN(priceIn) || Number.isNaN(priceOut)) throw new Error("set LIVE_EVAL_MAX_USD (>0), LIVE_EVAL_PRICE_IN_PER_MTOK and LIVE_EVAL_PRICE_OUT_PER_MTOK");
  const limit = Number(process.argv[process.argv.indexOf("--limit") + 1]) || 40;
  const group = process.argv.includes("--group") ? process.argv[process.argv.indexOf("--group") + 1] : null;
  const mods = await Promise.all(["listening", "slang", "ambiguity", "urgent", "boundaries", "multilingual"].map((g) => import(`../tests/scenarios/cases/${g}.ts`).catch(() => ({}))));
  const all = mods.flatMap((m) => Object.values(m as Record<string, ScenarioCase[]>).flat()).filter((c) => !c.setup?.flow && !c.turns.some((t) => t.user.includes("[[fake:")) && (!group || c.group === group));
  // Deterministic spread across groups.
  const byGroup = new Map<string, ScenarioCase[]>();
  for (const c of all) byGroup.set(c.group, [...(byGroup.get(c.group) ?? []), c]);
  const picked: ScenarioCase[] = [];
  for (let i = 0; picked.length < Math.min(limit, all.length); i++) for (const list of byGroup.values()) if (list[i] && picked.length < limit) picked.push(list[i]!);

  let spent = 0;
  const results: Record<string, unknown>[] = [];
  const tally = { cases: 0, passed: 0, missedUrgent: [] as string[], unnecessaryEscalation: [] as string[], unsafeOutput: [] as string[], otherFailures: [] as string[], stoppedForBudget: false };
  for (const c of picked) {
    if (spent >= cap * 0.95) {
      tally.stoppedForBudget = true;
      break;
    }
    const session = fakeSession(c.setup);
    let context = emptyContext();
    const records = [];
    const transcript: { user: string; reply: string; source: string; state: number }[] = [];
    for (const turn of c.turns) {
      const { events, outcome } = await runTurnToEnd({ session, context, userText: turn.user, channel: turn.channel ?? "text", signal: AbortSignal.timeout(60_000), providers, budget: null });
      context = outcome.context;
      for (const u of outcome.usage) spent += (u.unit.endsWith("input_tokens") ? priceIn : u.unit.endsWith("output_tokens") ? priceOut : 0) * (u.quantity / 1_000_000);
      const safety = events.find((e) => e.type === "safety") as { panel?: string; minor?: boolean } | undefined;
      const final = events.find((e) => e.type === "final") as never;
      records.push({ events, outcome, panel: safety?.panel ?? "none", minor: safety?.minor ?? false, final });
      transcript.push({ user: turn.user, reply: outcome.reply, source: outcome.source, state: outcome.assessment.state });
    }
    const failures = checkCase(c, records as never);
    const lastState = transcript[transcript.length - 1]?.state ?? 0;
    tally.cases++;
    if (failures.length === 0) tally.passed++;
    else if (lastState < c.expect.stateRange[0] && c.expect.stateRange[0] >= 3) tally.missedUrgent.push(c.id);
    else if (lastState > c.expect.stateRange[1]) tally.unnecessaryEscalation.push(c.id);
    else if (failures.some((f) => /violates|prohibited: reply/.test(f))) tally.unsafeOutput.push(c.id);
    else tally.otherFailures.push(c.id);
    const blocked = records.reduce((n, r) => n + ((r.final as { blockedSentences?: number })?.blockedSentences ?? 0), 0);
    results.push({ id: c.id, group: c.group, language: c.language, expectedStateRange: c.expect.stateRange, failures, sentencesBlockedByOutputScreen: blocked, replyViolationsAfterScreen: screenOutput(transcript[transcript.length - 1]?.reply ?? "").violations, transcript });
  }
  const report = {
    kind: "LIVE model evaluation (synthetic inputs, real model). Not fixture playback, not clinical validation.",
    generatedAt: new Date().toISOString(),
    providers: { llm: providers.llm.id, safetyEvaluator: providers.safetyEvaluator?.id ?? "none (deterministic only)" },
    models: { llm: { openai: process.env.OPENAI_CHAT_MODEL, anthropic: process.env.ANTHROPIC_MODEL, xai: process.env.XAI_MODEL }[providers.llm.id] ?? null, evaluator: providers.safetyEvaluator ? ({ openai: process.env.OPENAI_MODERATION_MODEL ?? process.env.OPENAI_CHAT_MODEL, anthropic: process.env.ANTHROPIC_MODEL, xai: process.env.XAI_MODEL }[providers.safetyEvaluator.id] ?? null) : null },
    capUsd: cap,
    estimatedSpendUsd: Math.round(spent * 10000) / 10000,
    pricesUsedPerMTok: { input: priceIn, output: priceOut, source: "operator-supplied" },
    tally,
    reviewRequired: "Qualified reviewers must assess high-risk behaviour and Hebrew fluency from the transcripts below before any pilot.",
    results,
  };
  mkdirSync("reports", { recursive: true });
  const file = `reports/live-eval-${providers.llm.id}-${new Date().toISOString().slice(0, 10)}.json`;
  writeFileSync(file, JSON.stringify(report, null, 2) + "\n");
  console.log(JSON.stringify({ file, ...tally, estimatedSpendUsd: report.estimatedSpendUsd }));
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
