import { describe, expect, it } from "vitest";
import { prefetchChat } from "@/conversation/prefetch";
import { ProviderError, type LlmEvent, type LlmProvider, type UsageRecord } from "@/providers/types";

const usage: UsageRecord[] = [{ provider: "stub", unit: "llm_output_tokens", quantity: 5 }];
const llm = (mode: "ok" | "error" | "hang", calls: { n: number }): LlmProvider => ({
  id: "stub",
  simulated: false,
  async *streamChat(req): AsyncIterable<LlmEvent> {
    calls.n++;
    if (mode === "error") throw new ProviderError("stub", "unavailable");
    yield { type: "delta", text: "one. " };
    if (mode === "hang")
      await new Promise((_, reject) => {
        const stop = () => reject(new ProviderError("stub", "aborted"));
        if (req.signal.aborted) stop(); // like fetch: an already-cancelled signal fails at once
        else req.signal.addEventListener("abort", stop, { once: true });
      });
    await new Promise((r) => setTimeout(r, 5));
    yield { type: "delta", text: "two." };
    yield { type: "usage", records: usage };
  },
});
const req = { system: "s", messages: [{ role: "user" as const, content: "hi" }], maxOutputTokens: 10 };
const drain = async (g: AsyncIterable<LlmEvent>) => {
  const out: string[] = [];
  for await (const ev of g) out.push(ev.type === "delta" ? ev.text : "usage");
  return out;
};

describe("early model request held behind the safety evaluator", () => {
  it("hands over exactly what a direct request would have produced, once, when the request is identical", async () => {
    const calls = { n: 0 };
    const discardedUsage: UsageRecord[][] = [];
    const spec = prefetchChat(llm("ok", calls), req, new AbortController().signal, (u) => discardedUsage.push(u));
    await new Promise((r) => setTimeout(r, 20)); // already finished before anyone asks
    expect(spec.matches("s", [{ role: "user", content: "hi" }], 10)).toBe(true);
    expect(await drain(spec.take())).toEqual(["one. ", "two.", "usage"]);
    spec.discard(); // no effect after it was taken
    expect(discardedUsage).toEqual([]);
    expect(calls.n).toBe(1);
  });
  it("is not used when the evaluator changed the prompt, and its usage is still metered", async () => {
    const calls = { n: 0 };
    const discardedUsage: UsageRecord[][] = [];
    const spec = prefetchChat(llm("ok", calls), req, new AbortController().signal, (u) => discardedUsage.push(u));
    expect(spec.matches("s plus a safety context line", req.messages, 10)).toBe(false);
    expect(spec.matches("s", [...req.messages, { role: "user", content: "more" }], 10)).toBe(false);
    spec.discard();
    expect(spec.matches("s", req.messages, 10)).toBe(false); // never after a discard
    await new Promise((r) => setTimeout(r, 30));
    expect(discardedUsage).toEqual([usage]);
  });
  it("surfaces a provider failure to the caller and stops when the turn is cancelled", async () => {
    const failed = prefetchChat(llm("error", { n: 0 }), req, new AbortController().signal, () => undefined);
    await expect(drain(failed.take())).rejects.toThrow();
    const parent = new AbortController();
    const hanging = prefetchChat(llm("hang", { n: 0 }), req, parent.signal, () => undefined);
    const reading = drain(hanging.take());
    parent.abort();
    await expect(reading).rejects.toThrow();
  });
});
