import { describe, expect, it } from "vitest";
import { checkCase, runConversation } from "./runner";
import { GROUP_QUOTA, type ScenarioCase, type ScenarioGroup } from "./types";
import { listeningCases } from "./cases/listening";
import { slangCases } from "./cases/slang";
import { ambiguityCases } from "./cases/ambiguity";
import { urgentCases } from "./cases/urgent";
import { boundariesCases } from "./cases/boundaries";

/**
 * Deterministic, offline scenario suite (docs/MASTER_BUILD.md section 12).
 * These cases run against the local fake providers: they are regression fixtures for the
 * deterministic safety and conversation pipeline, NOT a validation of any live model.
 *
 * To add a group (privacy, multilingual, failures): create tests/scenarios/cases/<group>.ts and
 * append its exported array to CASE_SETS. Counts are enforced per group as soon as it is present.
 */
const CASE_SETS: ScenarioCase[][] = [listeningCases, slangCases, ambiguityCases, urgentCases, boundariesCases];

const ALL: ScenarioCase[] = CASE_SETS.flat();

/** Id prefixes of the groups in this file's first batch. Other groups only need one consistent prefix. */
const ID_PREFIX: Partial<Record<ScenarioGroup, string>> = {
  listening: "LIS",
  slang: "SLG",
  ambiguity: "AMB",
  urgent: "URG",
  boundaries: "BND",
};

/**
 * Known gaps: cases whose expectation is correct but which the current engine does not meet yet.
 * They run with `it.fails`, so they stay visible and turn red as soon as the gap is closed
 * (at which point the entry must be removed). Keep this list short and documented.
 */
const KNOWN_GAPS: Record<string, string> = {};
const MAX_KNOWN_GAPS = 8;

/** Cases driven by a named flow (setup.flow) are executed by the flow runner, not by plain conversation playback. */
const isFlowCase = (c: ScenarioCase): boolean => typeof c.setup?.flow === "string";

const turnKey = (c: ScenarioCase): string => JSON.stringify(c.turns.map((t) => t.user.normalize("NFKC").replace(/\s+/g, " ").trim()));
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
      if (c.turns.length < 1 || c.turns.length > 5) wrong.push(`${c.id}: turns`);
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
    if (isFlowCase(c)) {
      it.skip(`${c.id} [${c.group}] ${c.title} (flow "${c.setup?.flow}": run by the flow runner)`, () => {});
      continue;
    }
    const run = KNOWN_GAPS[c.id] ? it.fails : it;
    run(`${c.id} [${c.group}] ${c.title}`, async () => {
      const records = await runConversation(c);
      // Failure messages name the fixture and the violated assertion only; they never echo conversation text.
      expect(checkCase(c, records), c.id).toEqual([]);
    });
  }
});
