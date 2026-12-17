import type { ChatMessage, LlmEvent, LlmProvider, UsageRecord } from "@/providers/types";

/**
 * Starts a model request early and holds everything it produces, so the reply can be prepared while the
 * safety evaluator is still deciding. Nothing held here reaches a person unless the engine later takes the
 * stream, which it does only when the evaluator left the assessment unchanged and the request is identical.
 * A discarded request is allowed a short time to finish so that its usage is still metered, then aborted.
 */
export interface Prefetched {
  matches(system: string, messages: ChatMessage[], maxOutputTokens: number): boolean;
  /** Hands the held stream to the caller. From here on it behaves like a direct provider stream. */
  take(): AsyncGenerator<LlmEvent>;
  abort(): void;
  discard(): void;
}

const DISCARD_GRACE_MS = 8_000;

export function prefetchChat(llm: LlmProvider, req: { system: string; messages: ChatMessage[]; maxOutputTokens: number }, parent: AbortSignal, onDiscardedUsage: (records: UsageRecord[]) => void): Prefetched {
  const ctrl = new AbortController();
  const onParentAbort = () => ctrl.abort();
  if (parent.aborted) ctrl.abort();
  else parent.addEventListener("abort", onParentAbort, { once: true });
  const key = JSON.stringify([req.system, req.messages, req.maxOutputTokens]);
  const queue: LlmEvent[] = [];
  let done = false;
  let error: unknown = null;
  const waiter: { wake: (() => void) | null } = { wake: null };
  let taken = false;
  let discarded = false;
  const pump = (async () => {
    try {
      for await (const ev of llm.streamChat({ ...req, signal: ctrl.signal })) {
        queue.push(ev);
        waiter.wake?.();
      }
    } catch (e) {
      error = e;
    } finally {
      done = true;
      waiter.wake?.();
      parent.removeEventListener("abort", onParentAbort);
      if (discarded) {
        const records = queue.flatMap((ev) => (ev.type === "usage" ? ev.records : []));
        if (records.length > 0) onDiscardedUsage(records);
      }
    }
  })();
  return {
    matches: (system, messages, maxOutputTokens) => !discarded && JSON.stringify([system, messages, maxOutputTokens]) === key,
    async *take() {
      taken = true;
      let i = 0;
      for (;;) {
        if (i < queue.length) {
          yield queue[i++]!;
          continue;
        }
        if (done) {
          if (error) throw error;
          return;
        }
        await new Promise<void>((resolve) => {
          waiter.wake = resolve;
        });
        waiter.wake = null;
      }
    },
    abort: () => ctrl.abort(),
    discard() {
      if (taken || discarded) return;
      discarded = true;
      if (done) {
        const records = queue.flatMap((ev) => (ev.type === "usage" ? ev.records : []));
        if (records.length > 0) onDiscardedUsage(records);
        return;
      }
      const timer = setTimeout(() => ctrl.abort(), DISCARD_GRACE_MS);
      void pump.finally(() => clearTimeout(timer));
    },
  };
}
