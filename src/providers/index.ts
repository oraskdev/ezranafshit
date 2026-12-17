import { getEnv, type Env } from "@/config/env";
import { FakeLlm, FakeRealtime, FakeSafetyEvaluator, FakeStt, FakeTts } from "./fake";
import { OpenAiCompatLlm, OpenAiCompatSafetyEvaluator, OpenAiRealtime, OpenAiStt, OpenAiTts, type VoiceMap } from "./openai";
import { AnthropicLlm, AnthropicSafetyEvaluator } from "./anthropic";
import type { LlmEvent, LlmProvider, LlmRequest, RealtimeProvider, SafetyEvaluator, SttProvider, TtsProvider } from "./types";
import { configuredLlms, getModelPriority, type LlmId } from "@/config/routing";

export interface Providers {
  llm: LlmProvider;
  stt: SttProvider;
  tts: TtsProvider;
  safetyEvaluator: SafetyEvaluator | null;
  realtime: RealtimeProvider;
}

/** Voice mapping. STATUS: provisional; requires native-speaker listening review before pilot. */
export function voiceMap(): VoiceMap {
  const raw = process.env.OPENAI_TTS_VOICES;
  const def: VoiceMap = { warm_feminine: "coral", calm_masculine: "ash", young_adult: "alloy", mature: "sage" };
  if (!raw) return def;
  try {
    return { ...def, ...(JSON.parse(raw) as Partial<VoiceMap>) };
  } catch {
    return def;
  }
}

/** Every language model that has a key and a model configured. Simulation is never in this map. */
export function buildLlms(env: Env = getEnv()): Partial<Record<LlmId, LlmProvider>> {
  const reasoning = process.env.OPENAI_REASONING_EFFORT || undefined;
  const out: Partial<Record<LlmId, LlmProvider>> = {};
  for (const id of configuredLlms(env)) {
    if (id === "openai") out.openai = new OpenAiCompatLlm({ provider: "openai", baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY!, model: env.OPENAI_CHAT_MODEL!, reasoningEffort: reasoning });
    else if (id === "xai") out.xai = new OpenAiCompatLlm({ provider: "xai", baseUrl: env.XAI_BASE_URL, apiKey: env.XAI_API_KEY!, model: env.XAI_MODEL! });
    else out.anthropic = new AnthropicLlm({ apiKey: env.ANTHROPIC_API_KEY!, baseUrl: env.ANTHROPIC_BASE_URL, model: env.ANTHROPIC_MODEL! });
  }
  return out;
}

/**
 * Answers with the first provider of the current priority order. A later provider is tried only when the one
 * before it fails before producing any text; once text has started, a failure is reported as usual.
 * Usage records keep the id of the provider that actually answered, so cost is attributed correctly.
 */
export class RoutedLlm implements LlmProvider {
  readonly simulated = false;
  constructor(
    readonly id: string,
    private readonly llms: Partial<Record<LlmId, LlmProvider>>,
    private readonly order: () => Promise<LlmId[]> = () => getModelPriority(),
  ) {}
  async *streamChat(req: LlmRequest): AsyncIterable<LlmEvent> {
    const order = (await this.order()).filter((id) => this.llms[id]);
    const chain = order.length > 0 ? order : (Object.keys(this.llms) as LlmId[]).filter((id) => id === this.id);
    let lastError: unknown = new Error("no language model is configured");
    for (let i = 0; i < chain.length; i++) {
      let started = false;
      try {
        for await (const ev of this.llms[chain[i]!]!.streamChat(req)) {
          if (ev.type === "delta") started = true;
          yield ev;
        }
        return;
      } catch (e) {
        if (started || req.signal.aborted || i === chain.length - 1) throw e;
        lastError = e;
        process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level: "warn", event: "llm_failover", from: chain[i], to: chain[i + 1] }) + "\n");
      }
    }
    throw lastError;
  }
}

/** Voices of the speech-to-speech model. STATUS: provisional; a native speaker must listen before any pilot. */
export function realtimeVoiceMap(): VoiceMap {
  const def: VoiceMap = { warm_feminine: "marin", calm_masculine: "cedar", young_adult: "alloy", mature: "sage" };
  const raw = process.env.OPENAI_REALTIME_VOICES;
  if (!raw) return def;
  try {
    return { ...def, ...(JSON.parse(raw) as Partial<VoiceMap>) };
  } catch {
    return def;
  }
}

export function buildProviders(env: Env = getEnv()): Providers {
  const reasoning = process.env.OPENAI_REASONING_EFFORT || undefined;
  const llms = buildLlms(env);
  const llm: LlmProvider = env.LLM_PROVIDER === "fake" ? new FakeLlm() : new RoutedLlm(env.LLM_PROVIDER, llms);
  let safetyEvaluator: SafetyEvaluator | null;
  switch (env.SAFETY_EVAL_PROVIDER) {
    case "openai":
      safetyEvaluator = new OpenAiCompatSafetyEvaluator({ provider: "openai", baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY!, model: env.OPENAI_MODERATION_MODEL ?? env.OPENAI_CHAT_MODEL!, reasoningEffort: reasoning });
      break;
    case "xai":
      safetyEvaluator = new OpenAiCompatSafetyEvaluator({ provider: "xai", baseUrl: env.XAI_BASE_URL, apiKey: env.XAI_API_KEY!, model: env.XAI_MODEL! });
      break;
    case "anthropic":
      safetyEvaluator = new AnthropicSafetyEvaluator({ apiKey: env.ANTHROPIC_API_KEY!, baseUrl: env.ANTHROPIC_BASE_URL, model: env.ANTHROPIC_MODEL! });
      break;
    case "fake":
      safetyEvaluator = new FakeSafetyEvaluator();
      break;
    default:
      safetyEvaluator = null;
  }
  const stt: SttProvider = env.STT_PROVIDER === "openai" ? new OpenAiStt({ baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY!, model: env.OPENAI_STT_MODEL! }) : new FakeStt();
  const tts: TtsProvider = env.TTS_PROVIDER === "openai" ? new OpenAiTts({ baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY!, model: env.OPENAI_TTS_MODEL! }, voiceMap()) : new FakeTts();
  const realtime: RealtimeProvider =
    env.OPENAI_API_KEY && env.OPENAI_REALTIME_MODEL ? new OpenAiRealtime({ baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_REALTIME_MODEL, transcriptionModel: env.OPENAI_STT_MODEL }, realtimeVoiceMap()) : new FakeRealtime();
  return { llm, stt, tts, safetyEvaluator, realtime };
}

declare global {
  var __hfyProviders: Providers | undefined;
}
export function getProviders(): Providers {
  if (!globalThis.__hfyProviders) globalThis.__hfyProviders = buildProviders();
  return globalThis.__hfyProviders;
}
export function setProvidersForTests(p: Providers | undefined): void {
  globalThis.__hfyProviders = p;
}
