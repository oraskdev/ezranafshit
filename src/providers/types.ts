import type { SafetyCategory, SafetyState } from "@/safety/types";

export type UsageUnit =
  | "llm_input_tokens"
  | "llm_output_tokens"
  | "stt_audio_seconds"
  | "stt_input_tokens"
  | "stt_output_tokens"
  | "tts_characters"
  | "safety_eval_input_tokens"
  | "safety_eval_output_tokens"
  | "realtime_session_minutes"
  | "realtime_audio_input_tokens"
  | "realtime_audio_output_tokens"
  | "realtime_text_input_tokens"
  | "realtime_text_output_tokens"
  | "retry"
  | "email_message";

export interface UsageRecord {
  provider: string;
  unit: UsageUnit;
  quantity: number;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface LlmRequest {
  system: string;
  messages: ChatMessage[];
  maxOutputTokens: number;
  signal: AbortSignal;
}

export type LlmEvent = { type: "delta"; text: string } | { type: "usage"; records: UsageRecord[] };

export interface LlmProvider {
  id: string;
  simulated: boolean;
  streamChat(req: LlmRequest): AsyncIterable<LlmEvent>;
}

export interface SttResult {
  text: string;
  usage: UsageRecord[];
}
export interface SttProvider {
  id: string;
  simulated: boolean;
  transcribe(input: { audio: Buffer; mime: string; locale: string; signal: AbortSignal; hint?: string }): Promise<SttResult>;
}

export interface TtsResult {
  audio: Buffer;
  mime: string;
  usage: UsageRecord[];
}
export type VoiceId = "warm_feminine" | "calm_masculine" | "young_adult" | "mature";
export const VOICE_IDS: VoiceId[] = ["warm_feminine", "calm_masculine", "young_adult", "mature"];
export interface TtsProvider {
  id: string;
  simulated: boolean;
  synthesize(input: { text: string; voice: VoiceId; speed: number; locale: string; signal: AbortSignal }): Promise<TtsResult>;
  /**
   * Optional low-latency path: raw 16-bit little-endian mono PCM at `sampleRate`, yielded while the
   * provider is still synthesising, so playback can start before the sentence is complete.
   */
  synthesizeStream?(input: { text: string; voice: VoiceId; speed: number; locale: string; signal: AbortSignal }): Promise<TtsStream>;
}
export interface TtsStream {
  sampleRate: number;
  chunks: AsyncIterable<Uint8Array>;
  usage: UsageRecord[];
}

export interface SafetyVerdict {
  state: SafetyState;
  category: SafetyCategory | null;
  usage: UsageRecord[];
}
export interface SafetyEvaluator {
  id: string;
  simulated: boolean;
  evaluate(input: { text: string; history: ChatMessage[]; signal: AbortSignal }): Promise<SafetyVerdict>;
}

export interface RealtimeCredential {
  clientSecret: string;
  expiresAt: number;
  model: string;
  endpoint: string;
}
export interface RealtimeProvider {
  id: string;
  simulated: boolean;
  /** `locale` is the language the caller is expected to speak; it guides the live transcript used for safety checks. */
  mintCredential(input: { instructions: string; voice: VoiceId; locale?: string; signal: AbortSignal }): Promise<RealtimeCredential>;
}

export class ProviderError extends Error {
  readonly kind = "ProviderError";
  constructor(
    public readonly provider: string,
    public readonly code: "timeout" | "rate_limited" | "unavailable" | "refused" | "bad_response" | "auth" | "aborted",
    message?: string,
    public readonly status?: number,
  ) {
    super(message ?? `${provider}: ${code}`);
  }
}

export function isProviderError(e: unknown): e is ProviderError {
  return typeof e === "object" && e !== null && (e as { kind?: string }).kind === "ProviderError";
}

export function classifyHttp(provider: string, status: number): ProviderError {
  if (status === 401 || status === 403) return new ProviderError(provider, "auth", undefined, status);
  if (status === 429) return new ProviderError(provider, "rate_limited", undefined, status);
  if (status >= 500) return new ProviderError(provider, "unavailable", undefined, status);
  return new ProviderError(provider, "bad_response", undefined, status);
}
