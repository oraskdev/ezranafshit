import Anthropic from "@anthropic-ai/sdk";
import { SAFETY_EVAL_PROMPT } from "@/conversation/prompts";
import type { ChatMessage, LlmEvent, LlmProvider, LlmRequest, SafetyEvaluator, UsageRecord } from "./types";
import { ProviderError } from "./types";
import { evaluatorMessages, parseVerdict } from "./openai";

/**
 * Anthropic adapter (official SDK). The model id comes from configuration.
 * Thinking stays at the model default; depth is steered with a low effort level
 * because conversational turns are short and latency-sensitive.
 */
export interface AnthropicConfig {
  apiKey: string;
  baseUrl?: string;
  model: string;
  effort?: "low" | "medium" | "high";
}

function mapError(e: unknown): ProviderError {
  if (e instanceof ProviderError) return e;
  if (e instanceof Anthropic.APIUserAbortError) return new ProviderError("anthropic", "aborted");
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return new ProviderError("anthropic", "auth", undefined, e.status);
  if (e instanceof Anthropic.RateLimitError) return new ProviderError("anthropic", "rate_limited", undefined, e.status);
  if (e instanceof Anthropic.APIConnectionTimeoutError) return new ProviderError("anthropic", "timeout");
  if (e instanceof Anthropic.APIConnectionError) return new ProviderError("anthropic", "unavailable");
  if (e instanceof Anthropic.APIError) return new ProviderError("anthropic", (e.status ?? 500) >= 500 ? "unavailable" : "bad_response", undefined, e.status);
  if ((e as { name?: string })?.name === "AbortError") return new ProviderError("anthropic", "aborted");
  return new ProviderError("anthropic", "unavailable", (e as Error)?.message);
}

/** Models that accept the server-side refusal fallback parameter. */
const SUPPORTS_FALLBACK = /^claude-(?:opus-5|fable-5-[12]|sonnet-5-5)/;

function usageRecords(prefix: "llm" | "safety_eval", usage: { input_tokens?: number | null; output_tokens?: number | null; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null } | undefined): UsageRecord[] {
  const input = (usage?.input_tokens ?? 0) + (usage?.cache_read_input_tokens ?? 0) + (usage?.cache_creation_input_tokens ?? 0);
  return [
    { provider: "anthropic", unit: `${prefix}_input_tokens`, quantity: input },
    { provider: "anthropic", unit: `${prefix}_output_tokens`, quantity: usage?.output_tokens ?? 0 },
  ];
}

export class AnthropicLlm implements LlmProvider {
  id = "anthropic";
  simulated = false;
  private readonly client: Anthropic;
  constructor(private readonly cfg: AnthropicConfig) {
    this.client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl, maxRetries: 1, timeout: 30_000 });
  }
  async *streamChat(req: LlmRequest): AsyncIterable<LlmEvent> {
    const useFallback = SUPPORTS_FALLBACK.test(this.cfg.model);
    try {
      const params = {
        model: this.cfg.model,
        // Thinking tokens count toward max_tokens, so leave headroom above the visible reply budget.
        max_tokens: Math.max(2048, req.maxOutputTokens * 4),
        system: [{ type: "text" as const, text: req.system, cache_control: { type: "ephemeral" as const } }],
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
        output_config: { effort: this.cfg.effort ?? "low" },
        ...(useFallback ? { betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" } : {}),
      };
      // The fallback fields are beta parameters that may be newer than the installed SDK types.
      const stream = this.client.beta.messages.stream(params as unknown as Parameters<typeof this.client.beta.messages.stream>[0], { signal: req.signal });
      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          yield { type: "delta", text: event.delta.text };
        }
      }
      const final = await stream.finalMessage();
      if (final.stop_reason === "refusal") throw new ProviderError("anthropic", "refused");
      yield { type: "usage", records: usageRecords("llm", final.usage) };
    } catch (e) {
      throw mapError(e);
    }
  }
}

export class AnthropicSafetyEvaluator implements SafetyEvaluator {
  id = "anthropic";
  simulated = false;
  private readonly client: Anthropic;
  constructor(private readonly cfg: AnthropicConfig) {
    this.client = new Anthropic({ apiKey: cfg.apiKey, baseURL: cfg.baseUrl, maxRetries: 0, timeout: 10_000 });
  }
  async evaluate(input: { text: string; history: ChatMessage[]; signal: AbortSignal }) {
    try {
      const res = await this.client.messages.create(
        {
          model: this.cfg.model,
          max_tokens: 1024,
          system: SAFETY_EVAL_PROMPT,
          messages: [{ role: "user", content: evaluatorMessages(input.text, input.history) }],
          output_config: { effort: "low" },
        },
        { signal: input.signal },
      );
      if (res.stop_reason === "refusal") throw new ProviderError("anthropic", "refused");
      const text = res.content.map((b) => (b.type === "text" ? b.text : "")).join("");
      const verdict = parseVerdict("anthropic", text);
      return { ...verdict, usage: usageRecords("safety_eval", res.usage) };
    } catch (e) {
      throw mapError(e);
    }
  }
}
