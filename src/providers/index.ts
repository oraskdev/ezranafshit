import { getEnv, type Env } from "@/config/env";
import { FakeLlm, FakeRealtime, FakeSafetyEvaluator, FakeStt, FakeTts } from "./fake";
import { OpenAiCompatLlm, OpenAiCompatSafetyEvaluator, OpenAiRealtime, OpenAiStt, OpenAiTts, type VoiceMap } from "./openai";
import { AnthropicLlm, AnthropicSafetyEvaluator } from "./anthropic";
import type { LlmProvider, RealtimeProvider, SafetyEvaluator, SttProvider, TtsProvider } from "./types";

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

export function buildProviders(env: Env = getEnv()): Providers {
  const reasoning = process.env.OPENAI_REASONING_EFFORT || undefined;
  let llm: LlmProvider;
  switch (env.LLM_PROVIDER) {
    case "openai":
      llm = new OpenAiCompatLlm({ provider: "openai", baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY!, model: env.OPENAI_CHAT_MODEL!, reasoningEffort: reasoning });
      break;
    case "xai":
      llm = new OpenAiCompatLlm({ provider: "xai", baseUrl: env.XAI_BASE_URL, apiKey: env.XAI_API_KEY!, model: env.XAI_MODEL! });
      break;
    case "anthropic":
      llm = new AnthropicLlm({ apiKey: env.ANTHROPIC_API_KEY!, baseUrl: env.ANTHROPIC_BASE_URL, model: env.ANTHROPIC_MODEL! });
      break;
    default:
      llm = new FakeLlm();
  }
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
    env.OPENAI_API_KEY && env.OPENAI_REALTIME_MODEL ? new OpenAiRealtime({ baseUrl: env.OPENAI_BASE_URL, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_REALTIME_MODEL }, voiceMap()) : new FakeRealtime();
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
