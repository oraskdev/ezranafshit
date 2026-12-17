import { openWithKey, sealWithKey } from "@/security/crypto";
import type { ChatMessage } from "@/providers/types";
import type { GuestSession } from "./store";

/**
 * Sealed conversation context. The browser tab holds the ciphertext in memory only;
 * the server holds the key only inside the volatile session entry.
 */
const MAX_MESSAGES = 24;
const MAX_CHARS = 12_000;

export interface ConversationContext {
  v: 1;
  messages: ChatMessage[];
}

export function emptyContext(): ConversationContext {
  return { v: 1, messages: [] };
}

export function trimContext(ctx: ConversationContext): ConversationContext {
  let messages = ctx.messages.slice(-MAX_MESSAGES);
  let total = messages.reduce((n, m) => n + m.content.length, 0);
  while (messages.length > 2 && total > MAX_CHARS) {
    total -= messages[0]!.content.length;
    messages = messages.slice(1);
  }
  while (messages.length > 0 && messages[0]!.role !== "user") messages = messages.slice(1);
  return { v: 1, messages };
}

export function sealContext(session: GuestSession, ctx: ConversationContext): string {
  return sealWithKey(Buffer.from(session.ctxKey, "base64"), JSON.stringify(trimContext(ctx)), `ctx:${session.id}`);
}

export class ContextError extends Error {}

export function openContext(session: GuestSession, sealed: string | null | undefined): ConversationContext {
  if (!sealed) return emptyContext();
  if (sealed.length > 200_000) throw new ContextError("context too large");
  try {
    const parsed = JSON.parse(openWithKey(Buffer.from(session.ctxKey, "base64"), sealed, `ctx:${session.id}`)) as ConversationContext;
    if (parsed.v !== 1 || !Array.isArray(parsed.messages)) throw new Error("shape");
    return parsed;
  } catch {
    throw new ContextError("context could not be opened for this session");
  }
}
