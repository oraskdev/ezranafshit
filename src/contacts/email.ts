import { brand } from "@/config/brand";
import { getEnv } from "@/config/env";

/** Transactional e-mail boundary. The fake keeps messages in process memory for tests and local review. */
export interface OutboundEmail {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}
export interface EmailProvider {
  id: string;
  simulated: boolean;
  send(msg: OutboundEmail): Promise<{ providerRef: string }>;
}

declare global {
  var __hfyOutbox: (OutboundEmail & { providerRef: string; at: number })[] | undefined;
  var __hfyEmail: EmailProvider | undefined;
}

export class FakeEmail implements EmailProvider {
  id = "fake";
  simulated = true;
  async send(msg: OutboundEmail) {
    if (msg.to.endsWith("@fail.invalid")) throw new Error("simulated_delivery_failure");
    const outbox = (globalThis.__hfyOutbox ??= []);
    const existing = outbox.find((m) => m.idempotencyKey === msg.idempotencyKey);
    if (existing) return { providerRef: existing.providerRef };
    const providerRef = `fake_${outbox.length + 1}`;
    outbox.push({ ...msg, providerRef, at: Date.now() });
    if (outbox.length > 200) outbox.shift();
    return { providerRef };
  }
}
export function fakeOutbox() {
  return globalThis.__hfyOutbox ?? [];
}
export function clearFakeOutbox() {
  globalThis.__hfyOutbox = [];
}

export class ResendEmail implements EmailProvider {
  id = "resend";
  simulated = false;
  constructor(
    private readonly apiKey: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}
  async send(msg: OutboundEmail) {
    const res = await this.fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json", "idempotency-key": msg.idempotencyKey },
      body: JSON.stringify({ from: `${brand.emailFromName} <${brand.emailFromAddress}>`, to: [msg.to], subject: msg.subject, text: msg.text }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) throw new Error(`resend_http_${res.status}`);
    const json = (await res.json()) as { id?: string };
    if (!json.id) throw new Error("resend_bad_response");
    return { providerRef: json.id };
  }
}

export function getEmailProvider(): EmailProvider {
  if (!globalThis.__hfyEmail) {
    const env = getEnv();
    globalThis.__hfyEmail = env.EMAIL_PROVIDER === "resend" ? new ResendEmail(env.RESEND_API_KEY!) : new FakeEmail();
  }
  return globalThis.__hfyEmail;
}
export function setEmailProviderForTests(p: EmailProvider | undefined) {
  globalThis.__hfyEmail = p;
}
