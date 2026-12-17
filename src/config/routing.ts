import { getEnv, type Env } from "@/config/env";
import { getDb, type Queryable } from "@/db";

/**
 * Which language model answers conversations, in priority order.
 * The deploy-time default is the single provider named by LLM_PROVIDER. An owner or operations admin can
 * choose another order at runtime among the providers that have a key and a model configured; the first
 * one answers, and the next ones are used only when the one before fails before producing any text.
 * Simulation (LLM_PROVIDER=fake) is never part of an order and can never be selected.
 */
export const LLM_IDS = ["openai", "anthropic", "xai"] as const;
export type LlmId = (typeof LLM_IDS)[number];
export const LLM_PRIORITY_KEY = "llm_priority";

export function llmModelName(id: LlmId, env: Env = getEnv()): string | null {
  return ({ openai: env.OPENAI_CHAT_MODEL, anthropic: env.ANTHROPIC_MODEL, xai: env.XAI_MODEL }[id] ?? null) || null;
}

/** Providers that can actually be called: a key and a model are both present. Empty in simulation. */
export function configuredLlms(env: Env = getEnv()): LlmId[] {
  if (env.LLM_PROVIDER === "fake") return [];
  const has: Record<LlmId, boolean> = {
    openai: Boolean(env.OPENAI_API_KEY && env.OPENAI_CHAT_MODEL),
    anthropic: Boolean(env.ANTHROPIC_API_KEY && env.ANTHROPIC_MODEL),
    xai: Boolean(env.XAI_API_KEY && env.XAI_MODEL),
  };
  return LLM_IDS.filter((id) => has[id]);
}

export function defaultPriority(env: Env = getEnv()): LlmId[] {
  return env.LLM_PROVIDER === "fake" ? [] : [env.LLM_PROVIDER];
}

/** Keeps known, configured, distinct providers in the stored order. Falls back to the default when nothing is left. */
export function resolvePriority(stored: unknown, env: Env = getEnv()): LlmId[] {
  const configured = configuredLlms(env);
  const out: LlmId[] = [];
  if (Array.isArray(stored)) for (const v of stored) if (configured.includes(v as LlmId) && !out.includes(v as LlmId)) out.push(v as LlmId);
  return out.length > 0 ? out : defaultPriority(env);
}

declare global {
  var __hfyLlmPriority: { at: number; order: LlmId[] } | undefined;
  var __hfyLlmPriorityStored: unknown;
}

export async function getModelPriority(maxAgeMs = 5_000, q?: Queryable): Promise<LlmId[]> {
  const env = getEnv();
  if (env.LLM_PROVIDER === "fake") return [];
  const cached = globalThis.__hfyLlmPriority;
  if (!q && cached && Date.now() - cached.at < maxAgeMs) return cached.order;
  try {
    const db = q ?? (await getDb());
    const r = await db.query<{ value: unknown }>("SELECT value FROM app_settings WHERE key = $1", [LLM_PRIORITY_KEY]);
    globalThis.__hfyLlmPriorityStored = r.rows[0]?.value ?? null;
  } catch {
    // Database unreachable: keep the last order this process saw, so an operator's choice survives an outage.
  }
  const order = resolvePriority(globalThis.__hfyLlmPriorityStored, env);
  if (!q) globalThis.__hfyLlmPriority = { at: Date.now(), order };
  return order;
}

export function invalidateModelPriority(): void {
  globalThis.__hfyLlmPriority = undefined;
}
/** Test helper: forget the remembered order. */
export function resetModelPriority(): void {
  globalThis.__hfyLlmPriority = undefined;
  globalThis.__hfyLlmPriorityStored = undefined;
}
