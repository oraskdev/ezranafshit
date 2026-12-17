import { isSimulated } from "@/config/env";
import { getFlags } from "@/config/flags";
import { allowedPhonesFor } from "@/countries";
import { resourceOverlay } from "@/resources/overlay";
import { budgetStatus } from "@/reporting/budget";
import { memoryFactsForPrompt } from "@/memory";
import type { GuestSession } from "@/session/store";
import type { BudgetStatus } from "@/reporting/budget";

/** Loads the per-turn inputs that live outside the session: budget and (consented) memory facts. */
export async function turnInputs(session: GuestSession): Promise<{ budget: BudgetStatus | null; memoryFacts: string[]; allowedPhones: string[]; generationDisabled: boolean }> {
  let budget: BudgetStatus | null = null;
  try {
    budget = await budgetStatus();
  } catch {
    // Spend cannot be read. With paid providers, behave as if the cap were reached:
    // ordinary turns get the reviewed "limited" text, elevated-risk conversations continue.
    const sim = isSimulated();
    budget = sim.parts.includes("llm") ? null : { capMicroUsd: 0, spentMicroUsd: 0, pct: 100, reserveMicroUsd: 0, paidProviders: true, level: "exhausted" };
  }
  let memoryFacts: string[] = [];
  let generationDisabled = false;
  try {
    const flags = await getFlags();
    generationDisabled = flags.outage_mode;
    memoryFacts = await memoryFactsForPrompt(session.accountId, flags.memory);
  } catch {
    memoryFacts = [];
  }
  const allowedPhones = allowedPhonesFor(session.country, await resourceOverlay());
  return { budget, memoryFacts, allowedPhones, generationDisabled };
}
