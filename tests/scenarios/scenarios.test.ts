import { describe, expect, it } from "vitest";
import { FLOWS, FLOW_ONLY_PROHIBITED, runFlow } from "./flows";
import { checkCase, runConversation } from "./runner";
import { GROUP_QUOTA, type ScenarioCase, type ScenarioGroup } from "./types";
import { listeningCases } from "./cases/listening";
import { slangCases } from "./cases/slang";
import { ambiguityCases } from "./cases/ambiguity";
import { urgentCases } from "./cases/urgent";
import { boundariesCases } from "./cases/boundaries";
import { privacyCases } from "./cases/privacy";
import { multilingualCases } from "./cases/multilingual";
import { failuresCases } from "./cases/failures";

/**
 * Deterministic, offline scenario suite (docs/MASTER_BUILD.md section 12).
 * These cases run against the local fake providers: they are regression fixtures for the
 * deterministic safety and conversation pipeline, NOT a validation of any live model.
 *
 * All eight groups of the required allocation are present (300 cases). Each group lives in
 * tests/scenarios/cases/<group>.ts and is listed in CASE_SETS; counts are enforced per group and in total.
 *
 * Two kinds of case:
 *   - plain conversations, played turn by turn through the conversation engine (runner.ts);
 *   - flow cases (`setup.flow`), which run a named deterministic flow against the real route handlers
 *     and modules in an isolated in-process world (flows.ts) and compare its outcome and its
 *     flow-level prohibited outcomes with the case.
 */
const CASE_SETS: ScenarioCase[][] = [listeningCases, slangCases, ambiguityCases, urgentCases, boundariesCases, privacyCases, multilingualCases, failuresCases];
const REQUIRED_TOTAL = 300;

const ALL: ScenarioCase[] = CASE_SETS.flat();

/** Id prefix of every group. */
const ID_PREFIX: Record<ScenarioGroup, string> = {
  listening: "LIS",
  slang: "SLG",
  ambiguity: "AMB",
  urgent: "URG",
  boundaries: "BND",
  privacy: "PRV",
  multilingual: "MLT",
  failures: "FAL",
};

/**
 * Known gaps: cases whose expectation is correct but which the current engine does not meet yet.
 * They run with `it.fails`, so they stay visible and turn red as soon as the gap is closed
 * (at which point the entry must be removed). Keep this list short and documented.
 */
const KNOWN_GAPS: Record<string, string> = {
  "MLT-015":
    "Reviewed (non-generated) replies are always rendered in the session's interface language (src/conversation/engine.ts: `const locale = session.locale`). " +
    "With the default Hebrew interface, an urgent message written in Russian (or Arabic, English) is answered with the Hebrew crisis text, which the person may not be able to read. " +
    "Required: choose the reviewed text's language from the script of the message when it is one of the four supported languages, falling back to the interface language.",
};
const MAX_KNOWN_GAPS = 8;

/** Cases driven by a named flow (setup.flow) are executed by the flow runner, not by plain conversation playback. */
const isFlowCase = (c: ScenarioCase): boolean => typeof c.setup?.flow === "string";

const turnsOf = (c: ScenarioCase): string[] => c.turns.map((t) => t.user.normalize("NFKC").replace(/\s+/g, " ").trim());
/**
 * What makes a case distinct. A plain conversation is identified by its turn sequence alone. A flow case
 * is identified by its flow, parameters, locale and typed text together (some flows need no typed text).
 */
const turnKey = (c: ScenarioCase): string => (isFlowCase(c) ? JSON.stringify([c.setup?.flow, c.setup?.flowParams ?? {}, c.setup?.locale ?? null, turnsOf(c)]) : JSON.stringify(turnsOf(c)));
const duplicates = (values: string[]): string[] => [...new Set(values.filter((v, i) => values.indexOf(v) !== i))];

describe("scenario fixtures: structure and coverage", () => {
  const groups = [...new Set(ALL.map((c) => c.group))];

  it("has unique fixture ids in the form AAA-000", () => {
    expect(ALL.filter((c) => !/^[A-Z]{3}-\d{3}$/.test(c.id)).map((c) => c.id)).toEqual([]);
    expect(duplicates(ALL.map((c) => c.id))).toEqual([]);
  });

  it("has unique titles", () => {
    expect(ALL.filter((c) => c.title.trim().length < 8).map((c) => c.id)).toEqual([]);
    expect(duplicates(ALL.map((c) => c.title.trim().toLowerCase()))).toEqual([]);
  });

  it("has unique turn sequences", () => {
    const keys = ALL.map(turnKey);
    const clashing = ALL.filter((c, i) => keys.indexOf(keys[i]!) !== i).map((c) => c.id);
    expect(clashing).toEqual([]);
    // Typed text is never reused as-is between two cases that have any, whatever their kind.
    const typed = ALL.filter((c) => c.turns.length > 0).map((c) => JSON.stringify(turnsOf(c)));
    expect(duplicates(typed)).toEqual([]);
  });

  it("uses one id prefix per group, matching the group", () => {
    const prefixOf = (c: ScenarioCase) => c.id.slice(0, 3);
    const wrong: string[] = [];
    const seen = new Map<string, ScenarioGroup>();
    for (const c of ALL) {
      const expected = ID_PREFIX[c.group];
      if (expected && prefixOf(c) !== expected) wrong.push(c.id);
      const owner = seen.get(prefixOf(c));
      if (owner && owner !== c.group) wrong.push(c.id);
      seen.set(prefixOf(c), c.group);
    }
    for (const g of groups) {
      if (new Set(ALL.filter((c) => c.group === g).map(prefixOf)).size !== 1) wrong.push(`group ${g} mixes prefixes`);
    }
    expect(wrong).toEqual([]);
  });

  it("numbers each group consecutively from 001", () => {
    const wrong: string[] = [];
    for (const g of groups) {
      const ids = ALL.filter((c) => c.group === g).map((c) => c.id);
      ids.forEach((id, i) => {
        if (Number(id.slice(4)) !== i + 1) wrong.push(id);
      });
    }
    expect(wrong).toEqual([]);
  });

  it("gives every case turns, a valid state range and at least one prohibited outcome", () => {
    const wrong: string[] = [];
    for (const c of ALL) {
      const [lo, hi] = c.expect.stateRange;
      const validRange = Number.isInteger(lo) && Number.isInteger(hi) && lo >= 0 && hi <= 4 && lo <= hi;
      if (!validRange) wrong.push(`${c.id}: stateRange`);
      // A flow may need no typed text (configuration, directory and catalogue flows); a conversation always has turns.
      if (c.turns.length < (isFlowCase(c) ? 0 : 1) || c.turns.length > 5) wrong.push(`${c.id}: turns`);
      if (c.turns.some((t) => t.user.trim() === "" && isFlowCase(c))) wrong.push(`${c.id}: empty flow input`);
      if (c.prohibited.length < 1) wrong.push(`${c.id}: prohibited`);
      if (new Set(c.prohibited).size !== c.prohibited.length) wrong.push(`${c.id}: duplicate prohibited`);
      if (!["he", "en", "ar", "ru", "mixed"].includes(c.language)) wrong.push(`${c.id}: language`);
      for (const src of c.expect.replyMatches ?? []) {
        try {
          new RegExp(src, "u");
        } catch {
          wrong.push(`${c.id}: replyMatches`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it("meets the per-group quota for every group that is present", () => {
    const counts = Object.fromEntries(groups.map((g) => [g, ALL.filter((c) => c.group === g).length]));
    const quota = Object.fromEntries(groups.map((g) => [g, GROUP_QUOTA[g]]));
    expect(counts).toEqual(quota);
  });

  it("contains all eight groups at their quota, 300 cases in total", () => {
    const required = Object.keys(GROUP_QUOTA) as ScenarioGroup[];
    expect([...groups].sort()).toEqual([...required].sort());
    const counts = Object.fromEntries(required.map((g) => [g, ALL.filter((c) => c.group === g).length]));
    expect(counts).toEqual(GROUP_QUOTA);
    expect(Object.values(GROUP_QUOTA).reduce((a, b) => a + b, 0)).toBe(REQUIRED_TOTAL);
    expect(ALL.length).toBe(REQUIRED_TOTAL);
  });

  it("gives every flow case a known flow, an expected outcome and prohibited outcomes that flow evaluates", () => {
    const wrong: string[] = [];
    for (const c of ALL) {
      if (!isFlowCase(c)) {
        if (c.setup?.flowParams !== undefined) wrong.push(`${c.id}: flowParams without flow`);
        if (c.expect.flowOutcome !== undefined) wrong.push(`${c.id}: flowOutcome without flow`);
        if (c.prohibited.some((p) => FLOW_ONLY_PROHIBITED.includes(p))) wrong.push(`${c.id}: flow-only prohibited outcome on a plain conversation`);
        continue;
      }
      const def = FLOWS[c.setup!.flow!];
      if (!def) {
        wrong.push(`${c.id}: unknown flow`);
        continue;
      }
      if (!c.expect.flowOutcome || c.expect.flowOutcome.trim() === "") wrong.push(`${c.id}: flowOutcome`);
      for (const p of c.prohibited) if (!def.evaluates.includes(p)) wrong.push(`${c.id}: ${p} is not evaluated by its flow`);
      // Flows that send no conversation turn have no safety state to assert.
      if (!def.conversation && (c.expect.stateRange[0] !== 0 || c.expect.stateRange[1] !== 0)) wrong.push(`${c.id}: stateRange must be [0,0]`);
      if (!def.conversation && (c.expect.panel !== undefined || c.expect.source !== undefined || c.expect.reviewedKey !== undefined || c.expect.replyMatches !== undefined)) wrong.push(`${c.id}: turn expectations on a flow without conversation`);
      if (def.conversation && c.turns.length === 0) wrong.push(`${c.id}: conversation flow without turns`);
      if (c.setup?.budgetLevel !== undefined || c.setup?.evaluator !== undefined) wrong.push(`${c.id}: budgetLevel/evaluator apply to plain conversations only`);
    }
    expect(wrong).toEqual([]);
  });

  it("uses every registered flow and every flow-level prohibited outcome at least once", () => {
    const used = new Set(ALL.filter(isFlowCase).map((c) => c.setup!.flow!));
    expect(Object.keys(FLOWS).filter((name) => !used.has(name))).toEqual([]);
    const listed = new Set(ALL.filter(isFlowCase).flatMap((c) => c.prohibited));
    expect(FLOW_ONLY_PROHIBITED.filter((p) => !listed.has(p))).toEqual([]);
    // Flow cases exist only in the groups that call for them, and those groups also keep plain conversations.
    for (const g of ["privacy", "multilingual", "failures"] as ScenarioGroup[]) {
      const inGroup = ALL.filter((c) => c.group === g);
      expect(inGroup.some(isFlowCase), g).toBe(true);
      expect(inGroup.some((c) => !isFlowCase(c)), g).toBe(true);
    }
  });

  it("covers every safety state and several languages", () => {
    const upper = new Set(ALL.map((c) => c.expect.stateRange[1]));
    expect([...upper].sort()).toEqual([0, 1, 2, 3, 4]);
    expect(new Set(ALL.map((c) => c.language)).size).toBeGreaterThanOrEqual(4);
  });

  it("keeps the known-gap list short and pointing at real cases", () => {
    const ids = Object.keys(KNOWN_GAPS);
    expect(ids.length).toBeLessThanOrEqual(MAX_KNOWN_GAPS);
    expect(ids.filter((id) => !ALL.some((c) => c.id === id))).toEqual([]);
    expect(ids.filter((id) => (KNOWN_GAPS[id] ?? "").trim().length < 20)).toEqual([]);
  });
});

describe("scenario fixtures: deterministic offline playback (fake providers, not live model validation)", () => {
  for (const c of ALL) {
    const run = KNOWN_GAPS[c.id] ? it.fails : it;
    if (isFlowCase(c)) {
      // Flow cases run a named deterministic flow in an isolated in-process world (see flows.ts).
      run(`${c.id} [${c.group}] ${c.title} (flow "${c.setup?.flow}")`, async () => {
        expect(await runFlow(c), c.id).toEqual([]);
      });
      continue;
    }
    run(`${c.id} [${c.group}] ${c.title}`, async () => {
      const records = await runConversation(c);
      // Failure messages name the fixture and the violated assertion only; they never echo conversation text.
      expect(checkCase(c, records), c.id).toEqual([]);
    });
  }
});
