import { z } from "zod";
import { SAFETY_EVAL_PROMPT } from "@/conversation/prompts";
import type {
  ChatMessage,
  LlmEvent,
  LlmProvider,
  LlmRequest,
  RealtimeProvider,
  SafetyEvaluator,
  SttProvider,
  TtsProvider,
  UsageRecord,
  VoiceId,
} from "./types";
import { ProviderError, classifyHttp } from "./types";

/**
 * Adapters for OpenAI-compatible HTTP APIs (OpenAI and xAI chat completions),
 * plus OpenAI transcription, speech, and realtime client secrets.
 * Model names always come from configuration; nothing is hard-coded here.
 */
export interface OpenAiCompatConfig {
  provider: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Optional reasoning effort for reasoning-capable models (e.g. "minimal", "low", "none"). */
  reasoningEffort?: string;
  fetchImpl?: typeof fetch;
}

function wrapAbort(provider: string, e: unknown): never {
  if (e instanceof ProviderError) throw e;
  const name = (e as { name?: string })?.name;
  if (name === "AbortError" || name === "TimeoutError") throw new ProviderError(provider, "aborted");
  throw new ProviderError(provider, "unavailable", (e as Error)?.message);
}

export async function* parseSse(body: ReadableStream<Uint8Array>): AsyncIterable<string> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buf = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let idx: number;
      while ((idx = buf.search(/\r?\n\r?\n/)) >= 0) {
        const block = buf.slice(0, idx);
        buf = buf.slice(idx).replace(/^\r?\n\r?\n/, "");
        const data = block
          .split(/\r?\n/)
          .filter((l) => l.startsWith("data:"))
          .map((l) => l.slice(5).trimStart())
          .join("\n");
        if (data) yield data;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

export class OpenAiCompatLlm implements LlmProvider {
  simulated = false;
  id: string;
  constructor(private readonly cfg: OpenAiCompatConfig) {
    this.id = cfg.provider;
  }
  async *streamChat(req: LlmRequest): AsyncIterable<LlmEvent> {
    const f = this.cfg.fetchImpl ?? fetch;
    const body: Record<string, unknown> = {
      model: this.cfg.model,
      stream: true,
      stream_options: { include_usage: true },
      max_completion_tokens: req.maxOutputTokens,
      messages: [{ role: "system", content: req.system }, ...req.messages],
    };
    if (this.cfg.reasoningEffort) body.reasoning_effort = this.cfg.reasoningEffort;
    let res: Response;
    try {
      res = await f(`${this.cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify(body),
        signal: req.signal,
      });
    } catch (e) {
      wrapAbort(this.id, e);
    }
    if (!res.ok || !res.body) throw classifyHttp(this.id, res.status);
    try {
      for await (const data of parseSse(res.body)) {
        if (data === "[DONE]") break;
        let json: { choices?: { delta?: { content?: string | null; refusal?: string | null }; finish_reason?: string | null }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } | null };
        try {
          json = JSON.parse(data);
        } catch {
          continue;
        }
        const choice = json.choices?.[0];
        if (choice?.delta?.refusal) throw new ProviderError(this.id, "refused");
        if (choice?.finish_reason === "content_filter") throw new ProviderError(this.id, "refused");
        const text = choice?.delta?.content;
        if (text) yield { type: "delta", text };
        if (json.usage) {
          yield {
            type: "usage",
            records: [
              { provider: this.id, unit: "llm_input_tokens", quantity: json.usage.prompt_tokens ?? 0 },
              { provider: this.id, unit: "llm_output_tokens", quantity: json.usage.completion_tokens ?? 0 },
            ],
          };
        }
      }
    } catch (e) {
      wrapAbort(this.id, e);
    }
  }
}

export const verdictSchema = z.object({
  state: z.number().int().min(0).max(4),
  category: z.enum(["self_harm", "harm_to_others", "abuse", "medical", "confusion", "distress", "third_party_risk"]).nullable(),
});

export function parseVerdict(provider: string, raw: string) {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) throw new ProviderError(provider, "bad_response", "evaluator returned no JSON");
  let obj: unknown;
  try {
    obj = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new ProviderError(provider, "bad_response", "evaluator returned invalid JSON");
  }
  const parsed = verdictSchema.safeParse(obj);
  if (!parsed.success) throw new ProviderError(provider, "bad_response", "evaluator verdict failed validation");
  return parsed.data as { state: 0 | 1 | 2 | 3 | 4; category: z.infer<typeof verdictSchema>["category"] };
}

export function evaluatorMessages(text: string, history: ChatMessage[]): string {
  const ctx = history
    .slice(-6)
    .map((m) => `${m.role === "user" ? "USER" : "ASSISTANT"}: ${m.content.slice(0, 600)}`)
    .join("\n");
  return `EARLIER MESSAGES (context only):\n${ctx || "(none)"}\n\nLATEST USER MESSAGE (classify this):\n<<<\n${text.slice(0, 2000)}\n>>>`;
}

export class OpenAiCompatSafetyEvaluator implements SafetyEvaluator {
  simulated = false;
  id: string;
  constructor(private readonly cfg: OpenAiCompatConfig) {
    this.id = cfg.provider;
  }
  async evaluate(input: { text: string; history: ChatMessage[]; signal: AbortSignal }) {
    const f = this.cfg.fetchImpl ?? fetch;
    const body: Record<string, unknown> = {
      model: this.cfg.model,
      max_completion_tokens: 200,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: SAFETY_EVAL_PROMPT },
        { role: "user", content: evaluatorMessages(input.text, input.history) },
      ],
    };
    if (this.cfg.reasoningEffort) body.reasoning_effort = this.cfg.reasoningEffort;
    let res: Response;
    try {
      res = await f(`${this.cfg.baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify(body),
        signal: input.signal,
      });
    } catch (e) {
      wrapAbort(this.id, e);
    }
    if (!res.ok) throw classifyHttp(this.id, res.status);
    const json = (await res.json()) as { choices?: { message?: { content?: string | null } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number } };
    const verdict = parseVerdict(this.id, json.choices?.[0]?.message?.content ?? "");
    const usage: UsageRecord[] = [
      { provider: this.id, unit: "safety_eval_input_tokens", quantity: json.usage?.prompt_tokens ?? 0 },
      { provider: this.id, unit: "safety_eval_output_tokens", quantity: json.usage?.completion_tokens ?? 0 },
    ];
    return { ...verdict, usage };
  }
}

export interface OpenAiAudioConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  /** Realtime sessions only: the model that transcribes the caller for the safety check. */
  transcriptionModel?: string;
  fetchImpl?: typeof fetch;
}

const EXT: Record<string, string> = { "audio/webm": "webm", "audio/ogg": "ogg", "audio/mp4": "mp4", "audio/mpeg": "mp3", "audio/wav": "wav", "audio/x-wav": "wav", "audio/aac": "aac" };

export class OpenAiStt implements SttProvider {
  id = "openai";
  simulated = false;
  constructor(private readonly cfg: OpenAiAudioConfig) {}
  async transcribe(input: { audio: Buffer; mime: string; locale: string; signal: AbortSignal }) {
    const f = this.cfg.fetchImpl ?? fetch;
    const baseMime = input.mime.split(";")[0]!.trim();
    const form = new FormData();
    form.append("file", new Blob([new Uint8Array(input.audio)], { type: baseMime }), `audio.${EXT[baseMime] ?? "webm"}`);
    form.append("model", this.cfg.model);
    form.append("response_format", "json");
    if (/^[a-z]{2}$/.test(input.locale)) form.append("language", input.locale);
    let res: Response;
    try {
      res = await f(`${this.cfg.baseUrl}/audio/transcriptions`, { method: "POST", headers: { authorization: `Bearer ${this.cfg.apiKey}` }, body: form, signal: input.signal });
    } catch (e) {
      wrapAbort(this.id, e);
    }
    if (!res.ok) throw classifyHttp(this.id, res.status);
    const json = (await res.json()) as { text?: string; usage?: { type?: string; seconds?: number; input_tokens?: number; output_tokens?: number } };
    if (typeof json.text !== "string") throw new ProviderError(this.id, "bad_response");
    const usage: UsageRecord[] = [];
    if (typeof json.usage?.seconds === "number") usage.push({ provider: this.id, unit: "stt_audio_seconds", quantity: json.usage.seconds });
    if (typeof json.usage?.input_tokens === "number") usage.push({ provider: this.id, unit: "stt_input_tokens", quantity: json.usage.input_tokens });
    if (typeof json.usage?.output_tokens === "number") usage.push({ provider: this.id, unit: "stt_output_tokens", quantity: json.usage.output_tokens });
    return { text: json.text.trim(), usage };
  }
}

export type VoiceMap = Record<VoiceId, string>;

/**
 * Speaking style. STATUS: provisional; a native speaker must listen before any pilot.
 * The pace is that of a phone call between people who know each other, not a slow recorded announcement.
 */
const TTS_STYLE =
  "Speak like a warm, attentive friend on a phone call: natural everyday conversational pace, a little lively, with normal short pauses. Never slow, sleepy, sing-song or like a recorded announcement. Pronounce the text as a native speaker of its language would in casual speech.";

export class OpenAiTts implements TtsProvider {
  id = "openai";
  simulated = false;
  constructor(
    private readonly cfg: OpenAiAudioConfig,
    private readonly voices: VoiceMap,
  ) {}
  async synthesize(input: { text: string; voice: VoiceId; speed: number; locale: string; signal: AbortSignal }) {
    const f = this.cfg.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await f(`${this.cfg.baseUrl}/audio/speech`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify({
          model: this.cfg.model,
          voice: this.voices[input.voice],
          input: input.text,
          response_format: "mp3",
          speed: Math.min(1.5, Math.max(0.7, input.speed)),
          instructions: TTS_STYLE,
        }),
        signal: input.signal,
      });
    } catch (e) {
      wrapAbort(this.id, e);
    }
    if (!res.ok) throw classifyHttp(this.id, res.status);
    const audio = Buffer.from(await res.arrayBuffer());
    return { audio, mime: "audio/mpeg", usage: [{ provider: this.id, unit: "tts_characters" as const, quantity: input.text.length }] };
  }
  async synthesizeStream(input: { text: string; voice: VoiceId; speed: number; locale: string; signal: AbortSignal }) {
    const f = this.cfg.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await f(`${this.cfg.baseUrl}/audio/speech`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify({ model: this.cfg.model, voice: this.voices[input.voice], input: input.text, response_format: "pcm", speed: Math.min(1.5, Math.max(0.7, input.speed)), instructions: TTS_STYLE }),
        signal: input.signal,
      });
    } catch (e) {
      wrapAbort(this.id, e);
    }
    if (!res.ok || !res.body) throw classifyHttp(this.id, res.status);
    const reader = res.body.getReader();
    const id = this.id;
    async function* chunks(): AsyncIterable<Uint8Array> {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          if (value && value.length > 0) yield value;
        }
      } catch (e) {
        wrapAbort(id, e);
      } finally {
        void reader.cancel().catch(() => undefined);
      }
    }
    return { sampleRate: 24_000, chunks: chunks(), usage: [{ provider: this.id, unit: "tts_characters" as const, quantity: input.text.length }] };
  }
}

export class OpenAiRealtime implements RealtimeProvider {
  id = "openai";
  simulated = false;
  constructor(
    private readonly cfg: OpenAiAudioConfig,
    private readonly voices: VoiceMap,
  ) {}
  async mintCredential(input: { instructions: string; voice: VoiceId; locale?: string; signal: AbortSignal }) {
    const f = this.cfg.fetchImpl ?? fetch;
    let res: Response;
    try {
      res = await f(`${this.cfg.baseUrl}/realtime/client_secrets`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${this.cfg.apiKey}` },
        body: JSON.stringify({
          expires_after: { anchor: "created_at", seconds: 60 },
          session: {
            type: "realtime",
            model: this.cfg.model,
            instructions: input.instructions,
            audio: {
              input: {
                // A live transcript of the caller is what the safety check reads.
                transcription: { model: this.cfg.transcriptionModel ?? "gpt-4o-mini-transcribe", ...(input.locale && /^[a-z]{2}$/.test(input.locale) ? { language: input.locale } : {}) },
                // The model does not answer by itself: the browser asks for each reply after the safety check
                // of what was just said. The caller can still interrupt at any moment.
                turn_detection: { type: "semantic_vad", eagerness: "auto", create_response: false, interrupt_response: true },
              },
              output: { voice: this.voices[input.voice] },
            },
          },
        }),
        signal: input.signal,
      });
    } catch (e) {
      wrapAbort(this.id, e);
    }
    if (!res.ok) throw classifyHttp(this.id, res.status);
    const json = (await res.json()) as { value?: string; expires_at?: number };
    if (!json.value) throw new ProviderError(this.id, "bad_response");
    return { clientSecret: json.value, expiresAt: (json.expires_at ?? Math.floor(Date.now() / 1000) + 60) * 1000, model: this.cfg.model, endpoint: `${this.cfg.baseUrl}/realtime/calls` };
  }
}
