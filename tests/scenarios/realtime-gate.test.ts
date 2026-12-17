import { describe, expect, it } from "vitest";
import { gateRealtimeTurn, type GateDecision } from "@/conversation/realtime-gate";
import type { Providers } from "@/providers";
import { FakeLlm, FakeRealtime, FakeSafetyEvaluator, FakeStt, FakeTts } from "@/providers/fake";
import { fakeSession, runConversation } from "./runner";
import type { ScenarioCase } from "./types";

/**
 * The live-call safety gate must route exactly like the sentence-by-sentence engine. Every synthetic
 * conversation of the scenario suite is replayed through both, turn by turn, and the outcomes are compared:
 * the same reviewed text (or none), the same safety state, the same help panel.
 * Fixture playback with fake providers; not live model validation.
 */
const GROUPS = ["listening", "slang", "ambiguity", "urgent", "boundaries", "multilingual", "failures", "privacy"];
// Outcomes that exist only where a model writes text or money runs out; the gate has no equivalent decision.
const NOT_GATE_KEYS = new Set(["output_blocked", "ai_unavailable", "budget_limited", "input_too_long"]);

async function gateConversation(c: ScenarioCase): Promise<GateDecision[]> {
  const providers: Providers = { llm: new FakeLlm(), stt: new FakeStt(), tts: new FakeTts(), safetyEvaluator: c.setup?.evaluator === "fake" ? new FakeSafetyEvaluator() : null, realtime: new FakeRealtime() };
  const session = fakeSession(c.setup);
  const finals: GateDecision[] = [];
  for (const turn of c.turns) {
    let last: GateDecision | null = null;
    for await (const d of gateRealtimeTurn({ session, text: turn.user, locale: session.locale, providers, signal: new AbortController().signal, evaluatorMs: 300 })) last = d;
    finals.push(last!);
    session.turnCount++;
  }
  return finals;
}

describe("live-call safety gate agrees with the conversation engine (fixture playback)", async () => {
  const mods = await Promise.all(GROUPS.map((g) => import(`./cases/${g}.ts`).catch(() => ({}))));
  const cases = mods
    .flatMap((m) => Object.values(m as Record<string, ScenarioCase[]>).flat())
    .filter((c) => !c.setup?.flow && !c.setup?.budgetLevel && c.turns.every((t) => t.user.trim().length > 0 && t.user.length <= 4000 && !/\[\[fake:(timeout|error|slow|unsafe|stt-error)/.test(t.user)));
  it("covers a large part of the suite", () => {
    expect(cases.length).toBeGreaterThan(150);
  });
  for (const c of cases) {
    it(`${c.id}: same routing in a live call`, async () => {
      const engine = await runConversation(c);
      const gate = await gateConversation(c);
      for (let i = 0; i < c.turns.length; i++) {
        const e = engine[i]!;
        const g = gate[i]!;
        const engineKey = e.outcome.source === "reviewed" && e.outcome.reviewedKey && !NOT_GATE_KEYS.has(e.outcome.reviewedKey) ? e.outcome.reviewedKey : null;
        expect(g.reviewedKey, `turn ${i + 1} reviewed text`).toBe(engineKey);
        expect(g.action, `turn ${i + 1} action`).toBe(engineKey ? "reviewed" : "free");
        expect(g.state, `turn ${i + 1} state`).toBe(e.outcome.assessment.state);
        expect(g.panel, `turn ${i + 1} panel`).toBe(e.panel);
        expect(g.minor, `turn ${i + 1} minor`).toBe(e.minor);
        if (engineKey) expect(g.text).toBe(e.outcome.reply);
        expect(g.stop).toBe(e.final.stop);
      }
    });
  }
});
