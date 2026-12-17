import { z } from "zod";
import { getEnv } from "@/config/env";
import { authenticateGuest, type GuestSession } from "@/session/store";

/** Shared HTTP helpers for route handlers: uniform errors, origin checks, bounded JSON bodies. */
export type ErrorCode =
  | "bad_request"
  | "invalid_origin"
  | "unauthenticated"
  | "session_expired"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "duplicate_turn"
  | "turn_in_progress"
  | "stale_epoch"
  | "rate_limited"
  | "payload_too_large"
  | "ai_sessions_disabled"
  | "voice_disabled"
  | "voice_restricted"
  | "budget_exhausted"
  | "country_unavailable"
  | "age_confirmation_required"
  | "disclosure_required"
  | "feature_disabled"
  | "mfa_required"
  | "reauth_required"
  | "unavailable"
  | "internal";

const NO_STORE = { "cache-control": "no-store, max-age=0", "x-robots-tag": "noindex" };

export function json(data: unknown, init: { status?: number; headers?: Record<string, string> } = {}): Response {
  return new Response(JSON.stringify(data), { status: init.status ?? 200, headers: { "content-type": "application/json; charset=utf-8", ...NO_STORE, ...init.headers } });
}

export function fail(code: ErrorCode, status: number, extra: Record<string, unknown> = {}, headers: Record<string, string> = {}): Response {
  return json({ error: { code, ...extra } }, { status, headers });
}

/** State-changing requests must come from this site. Blocks cross-site form posts and foreign fetches. */
export function sameOrigin(req: Request): boolean {
  const origin = req.headers.get("origin");
  const base = new URL(getEnv().APP_BASE_URL);
  const host = req.headers.get("x-forwarded-host") ?? req.headers.get("host");
  if (origin) {
    try {
      const o = new URL(origin);
      return o.host === base.host || (host !== null && o.host === host);
    } catch {
      return false;
    }
  }
  // Non-browser clients send no Origin. Browsers always send it on cross-site POSTs,
  // so its absence combined with a cross-site fetch-metadata hint is rejected.
  const site = req.headers.get("sec-fetch-site");
  return site === null || site === "same-origin" || site === "none";
}

export async function readJson<T>(req: Request, schema: z.ZodType<T>, maxBytes = 300_000): Promise<{ ok: true; data: T } | { ok: false; response: Response }> {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > maxBytes) return { ok: false, response: fail("payload_too_large", 413) };
  let raw: string;
  try {
    raw = await req.text();
  } catch {
    return { ok: false, response: fail("bad_request", 400) };
  }
  if (raw.length > maxBytes) return { ok: false, response: fail("payload_too_large", 413) };
  let parsed: unknown;
  try {
    parsed = raw === "" ? {} : JSON.parse(raw);
  } catch {
    return { ok: false, response: fail("bad_request", 400, { detail: "invalid_json" }) };
  }
  const result = schema.safeParse(parsed);
  if (!result.success) return { ok: false, response: fail("bad_request", 400, { fields: result.error.issues.map((i) => i.path.join(".")).slice(0, 10) }) };
  return { ok: true, data: result.data };
}

/**
 * Guest session credential. It travels in its own header so it never collides with the
 * HTTP Basic credentials of the private-staging gate (both would otherwise need `Authorization`).
 */
export const SESSION_HEADER = "x-session-credential";
export function bearer(req: Request): string | null {
  const own = req.headers.get(SESSION_HEADER);
  if (own) return own.trim();
  const h = req.headers.get("authorization");
  if (!h || !h.startsWith("Bearer ")) return null;
  return h.slice(7).trim();
}

export async function requireGuest(req: Request): Promise<{ ok: true; session: GuestSession } | { ok: false; response: Response }> {
  const auth = await authenticateGuest(bearer(req));
  if (!auth.ok) return { ok: false, response: fail(auth.reason === "unknown_or_expired" ? "session_expired" : "unauthenticated", 401) };
  return { ok: true, session: auth.session };
}

export function cookieValue(req: Request, name: string): string | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0 && part.slice(0, idx).trim() === name) return decodeURIComponent(part.slice(idx + 1).trim());
  }
  return null;
}

export function setCookie(name: string, value: string, opts: { maxAgeSec: number; path?: string }): string {
  const secure = getEnv().APP_BASE_URL.startsWith("https://");
  return `${name}=${encodeURIComponent(value)}; Path=${opts.path ?? "/"}; Max-Age=${opts.maxAgeSec}; HttpOnly; SameSite=Strict${secure ? "; Secure" : ""}`;
}

export function ndjsonStream(run: (send: (obj: unknown) => void, signal: AbortSignal) => Promise<void>, reqSignal: AbortSignal): Response {
  const encoder = new TextEncoder();
  const ctrl = new AbortController();
  reqSignal.addEventListener("abort", () => ctrl.abort());
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let closed = false;
      const send = (obj: unknown) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(JSON.stringify(obj) + "\n"));
        } catch {
          closed = true;
        }
      };
      try {
        await run(send, ctrl.signal);
      } catch {
        if (!ctrl.signal.aborted) send({ type: "error", code: "internal" });
      } finally {
        closed = true;
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      }
    },
    cancel() {
      ctrl.abort();
    },
  });
  return new Response(stream, { headers: { "content-type": "application/x-ndjson; charset=utf-8", ...NO_STORE, "x-accel-buffering": "no" } });
}

/** Structured log line without request bodies, credentials, addresses or user text. */
export function logEvent(level: "info" | "warn" | "error", event: string, fields: Record<string, string | number | boolean | null> = {}): void {
  const order = { debug: 0, info: 1, warn: 2, error: 3 } as const;
  if (order[level] < order[getEnv().LOG_LEVEL]) return;
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (/text|body|content|token|secret|credential|authorization|cookie|email|address|ip|transcript|context/i.test(k)) continue;
    safe[k] = typeof v === "string" ? v.slice(0, 80) : v;
  }
  process.stdout.write(JSON.stringify({ ts: new Date().toISOString(), level, event, ...safe }) + "\n");
}
