import { getFlags } from "@/config/flags";
import { budgetStatus } from "@/reporting/budget";
import { memoryFactsForPrompt } from "@/memory";
import type { GuestSession } from "@/session/store";
import type { BudgetStatus } from "@/reporting/budget";

/** Loads the per-turn inputs that live outside the session: budget and (consented) memory facts. */
export async function turnInputs(session: GuestSession): Promise<{ budget: BudgetStatus | null; memoryFacts: string[] }> {
  let budget: BudgetStatus | null = null;
  try {
    budget = await budgetStatus();
  } catch {
    budget = null;
  }
  let memoryFacts: string[] = [];
  try {
    const flags = await getFlags();
    memoryFacts = await memoryFactsForPrompt(session.accountId, flags.memory);
  } catch {
    memoryFacts = [];
  }
  return { budget, memoryFacts };
}
