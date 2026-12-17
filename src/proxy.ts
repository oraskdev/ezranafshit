import { NextResponse, type NextRequest } from "next/server";

/**
 * Edge gate for every request:
 *  - private staging: HTTP Basic auth for everything except health checks and signed webhooks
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

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const appEnv = process.env.APP_ENV ?? "development";
  const gate = process.env.STAGING_BASIC_AUTH;

  if (gate && !OPEN_WHEN_GATED.includes(pathname)) {
    const header = request.headers.get("authorization") ?? "";
    const ok = header.startsWith("Basic ") && timingSafeEqualStr(Buffer.from(header.slice(6), "base64").toString("utf8"), gate);
    if (!ok) {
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
  const allowIndexing = process.env.ALLOW_INDEXING === "true" && appEnv === "production";
  const isPrivate = PRIVATE_PREFIXES.some((p) => pathname === p || pathname.startsWith(`${p}/`));
  if (!allowIndexing || isPrivate) response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  if (isPrivate) response.headers.set("Cache-Control", "no-store, max-age=0");
  return response;
}

export const config = {
  matcher: [{ source: "/((?!_next/static|_next/image|brand/|favicon.ico).*)" }],
};
