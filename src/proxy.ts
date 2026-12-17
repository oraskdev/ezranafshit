import { createHmac } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { brand } from "@/config/brand";

/**
 * Edge gate for every request:
 *  - private staging: a sign-in page (cookie) for browsers and HTTP Basic auth for tools, on everything
 *    except health checks and signed webhooks
 *  - security headers and a nonce-based Content-Security-Policy
 *  - noindex unless indexing is explicitly allowed
 *  - no-store on private and API routes
 * This file must stay self-contained (no shared module state).
 */
const PRIVATE_PREFIXES = ["/api", "/chat", "/talk", "/memory", "/contacts", "/settings", "/admin", "/donate/sandbox", "/exit"];
const OPEN_WHEN_GATED = ["/api/health", "/api/ready", "/api/payments/webhook"];

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

const GATE_COOKIE = "stg_gate";
const GATE_PATH = "/__gate";
const GATE_DAYS = 30;
const GATE_ATTEMPTS = 10;
const GATE_WINDOW_MS = 10 * 60_000;
declare global {
  var __hfyGateAttempts: Map<string, { n: number; resetAt: number }> | undefined;
}

/** Cookie value for a browser that passed the gate. It changes whenever the gate credentials or the secret change. */
function gateToken(gate: string): string {
  return createHmac("sha256", process.env.SESSION_SECRET ?? gate).update(`staging-gate:${gate}`).digest("base64url");
}
function gateIp(request: NextRequest): string {
  return request.headers.get("cf-connecting-ip") ?? request.headers.get("true-client-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "unknown";
}
function gateAttemptAllowed(ip: string): boolean {
  const map = (globalThis.__hfyGateAttempts ??= new Map());
  const now = Date.now();
  if (map.size > 5000) for (const [k, v] of map) if (v.resetAt < now) map.delete(k);
  const cur = map.get(ip);
  if (!cur || cur.resetAt < now) {
    map.set(ip, { n: 1, resetAt: now + GATE_WINDOW_MS });
    return true;
  }
  cur.n++;
  return cur.n <= GATE_ATTEMPTS;
}
const esc = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
function safeNext(v: string | null | undefined): string {
  return v && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/\\") && !v.startsWith(GATE_PATH) ? v : "/";
}
function gatePage(next: string, status: number, error: string | null): NextResponse {
  const html = `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow"><title>${esc(brand.nameHe)} · כניסה</title>
<style>body{font-family:system-ui,-apple-system,"Segoe UI",Arial,sans-serif;background:#f6f4ef;color:#1f2a2e;margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center}main{width:min(92vw,26rem);background:#fff;border-radius:16px;padding:1.5rem;box-shadow:0 2px 12px rgba(0,0,0,.08)}h1{font-size:1.4rem;margin:0 0 .25rem}p{margin:.25rem 0 1rem;color:#4a5a60}label{display:block;font-weight:600;margin:.75rem 0 .25rem}input{width:100%;box-sizing:border-box;font-size:1.1rem;padding:.8rem;border:2px solid #8a9aa0;border-radius:10px}button{width:100%;margin-top:1.25rem;font-size:1.2rem;font-weight:700;padding:1rem;border:0;border-radius:12px;background:#1f5f6b;color:#fff}.err{color:#a11b1b;font-weight:600}</style></head>
<body><main><h1>${esc(brand.nameHe)}</h1><p>האתר נמצא בבדיקה פרטית. יש להיכנס עם שם המשתמש והסיסמה שקיבלת.</p>${error ? `<p class="err" role="alert">${esc(error)}</p>` : ""}
<form method="post" action="${GATE_PATH}"><input type="hidden" name="next" value="${esc(next)}"><label for="u">שם משתמש</label><input id="u" name="user" dir="ltr" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" required><label for="p">סיסמה</label><input id="p" name="password" type="password" dir="ltr" autocomplete="current-password" required><button type="submit">כניסה</button></form></main></body></html>`;
  return new NextResponse(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      "X-Robots-Tag": "noindex, nofollow, noarchive",
      "Cache-Control": "no-store",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const appEnv = process.env.APP_ENV ?? "development";
  // A public pilot has no sign-in gate.
  const gate = appEnv === "staging" && process.env.PUBLIC_PILOT === "true" ? undefined : process.env.STAGING_BASIC_AUTH;

  if (gate && !OPEN_WHEN_GATED.includes(pathname)) {
    const https = request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https";
    if (pathname === GATE_PATH && request.method === "POST") {
      if (!gateAttemptAllowed(gateIp(request))) return gatePage("/", 429, "יותר מדי ניסיונות. אפשר לנסות שוב בעוד כמה דקות.");
      const form = await request.formData().catch(() => null);
      const user = String(form?.get("user") ?? "").trim();
      const password = String(form?.get("password") ?? "");
      const next = safeNext(String(form?.get("next") ?? "/"));
      // The user name is compared without regard to letter case, because phone keyboards capitalise it.
      const sep = gate.indexOf(":");
      const ok = sep > 0 && timingSafeEqualStr(user.toLowerCase(), gate.slice(0, sep).toLowerCase()) && timingSafeEqualStr(password, gate.slice(sep + 1));
      if (!ok) return gatePage(next, 401, "שם המשתמש או הסיסמה אינם נכונים.");
      const target = request.nextUrl.clone();
      const q = next.indexOf("?");
      target.pathname = q === -1 ? next : next.slice(0, q);
      target.search = q === -1 ? "" : next.slice(q);
      const res = NextResponse.redirect(target, 303);
      res.headers.set("Cache-Control", "no-store");
      res.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
      res.cookies.set(GATE_COOKIE, gateToken(gate), { path: "/", maxAge: GATE_DAYS * 86400, httpOnly: true, sameSite: "lax", secure: https });
      return res;
    }
    const header = request.headers.get("authorization") ?? "";
    const cookie = request.cookies.get(GATE_COOKIE)?.value ?? "";
    const ok = (header.startsWith("Basic ") && timingSafeEqualStr(Buffer.from(header.slice(6), "base64").toString("utf8"), gate)) || (cookie.length > 0 && timingSafeEqualStr(cookie, gateToken(gate)));
    if (ok && pathname === GATE_PATH) {
      const home = request.nextUrl.clone();
      home.pathname = "/";
      home.search = "";
      return NextResponse.redirect(home, 303);
    }
    if (!ok) {
      // Browsers get a normal sign-in page (the native pop-up is unreliable on phones); tools get a Basic challenge.
      if (request.method === "GET" && (request.headers.get("accept") ?? "").includes("text/html")) return gatePage(safeNext(pathname + request.nextUrl.search), 401, null);
      return new NextResponse("Authentication required.", {
        status: 401,
        headers: { "WWW-Authenticate": 'Basic realm="Private staging", charset="UTF-8"', "X-Robots-Tag": "noindex, nofollow, noarchive", "Cache-Control": "no-store" },
      });
    }
  }

  const nonce = Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString("base64");
  const dev = appEnv === "development";
  const connect = ["'self'"];
  if (process.env.FLAG_REALTIME_VOICE === "true") connect.push("https://api.openai.com");
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "media-src 'self' blob: data:",
    "font-src 'self'",
    `connect-src ${connect.join(" ")}${dev ? " ws: wss:" : ""}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("content-security-policy", csp);
  requestHeaders.set("x-pathname", pathname);
  // Language of this request for pages that exist in several languages: an article's own language, or `?lang=`.
  // A saved choice (cookie) applies only when neither is present, so every language has its own address.
  const pathLang = /^\/resources\/(he|en|ar|ru)(?:\/|$)/.exec(pathname)?.[1];
  const queryLang = request.nextUrl.searchParams.get("lang");
  const lang = pathLang ?? (queryLang && /^(he|en|ar|ru)$/.test(queryLang) ? queryLang : null);
  if (lang) requestHeaders.set("x-lang", lang);
  else requestHeaders.delete("x-lang");

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  response.headers.set("X-Content-Type-Options", "nosniff");
  response.headers.set("X-Frame-Options", "DENY");
  response.headers.set("Referrer-Policy", "no-referrer");
  response.headers.set("Permissions-Policy", "microphone=(self), geolocation=(self), camera=(), payment=(), usb=(), interest-cohort=()");
  response.headers.set("Cross-Origin-Opener-Policy", "same-origin");
  response.headers.set("Cross-Origin-Resource-Policy", "same-origin");
  if (request.nextUrl.protocol === "https:" || request.headers.get("x-forwarded-proto") === "https") {
    response.headers.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  const allowIndexing = process.env.ALLOW_INDEXING === "true" && (appEnv === "production" || (appEnv === "staging" && process.env.PUBLIC_PILOT === "true"));
  const isPrivate = PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!allowIndexing || isPrivate) response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  if (isPrivate) response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|brand/|favicon.ico).*)" }],
};
