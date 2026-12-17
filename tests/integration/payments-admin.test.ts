import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACTIONS, runAction } from "@/admin/actions";
import { audit, verifyAuditChain } from "@/admin/audit";
import { bootstrapOwner } from "../../scripts/seed";
import { configuredLlms, getModelPriority, resetModelPriority, resolvePriority } from "@/config/routing";
import { RoutedLlm } from "@/providers";
import { ProviderError, type LlmProvider } from "@/providers/types";
import { ADMIN_COOKIE, adminFromToken, adminLogin, adminReauth, adminVerifyTotp, createAdmin, type AdminIdentity } from "@/admin/auth";
import { POST as adminAction } from "@/app/api/admin/action/route";
import { GET as adminExport } from "@/app/api/admin/export/route";
import { POST as webhook } from "@/app/api/payments/webhook/route";
import { POST as checkout } from "@/app/api/donate/checkout/route";
import { getFlags } from "@/config/flags";
import { countryActivation } from "@/countries";
import { visibleArticles } from "@/content/articles";
import { SandboxProvider, applyEvent, fundingSummary, getPaymentProvider } from "@/payments";
import { budgetStatus } from "@/reporting/budget";
import { recordUsage } from "@/reporting/metrics";
import { resourceOverlay } from "@/resources/overlay";
import { decryptField, totpCode } from "@/security/crypto";
import { createWorld, jsonRequest, reconfigure, type World } from "../helpers";

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(async () => world.close());

const sandbox = () => getPaymentProvider() as SandboxProvider;
const ev = (over: Partial<Parameters<SandboxProvider["buildEvent"]>[0]> & { id?: string }) => sandbox().buildEvent({ type: "payment.received", providerRef: "sbx_ref_1", kind: "one_time", amountMinor: 5000, currency: "ILS", occurredAt: "2026-12-17T10:00:00.000Z", ...over });
const post = (body: string, signature: string | null) => webhook(new Request("http://localhost:3000/api/payments/webhook", { method: "POST", headers: signature ? { "x-signature": signature } : {}, body }));

describe("donations: signed, idempotent, order-independent", () => {
  it("credits a replayed webhook exactly once", async () => {
    const { body, signature } = ev({ id: "evt_replay", providerRef: "sbx_replay" });
    const first = await post(body, signature);
    const second = await post(body, signature);
    const third = await post(body, signature);
    expect([first.status, second.status, third.status]).toEqual([200, 200, 200]);
    expect(((await second.json()) as { duplicate: boolean }).duplicate).toBe(true);
    const rows = await world.db.query<{ amount_minor: number; status: string }>("SELECT amount_minor, status FROM finance.donations WHERE provider_ref = 'sbx_replay'");
    expect(rows.rows).toEqual([{ amount_minor: 5000, status: "received" }]);
    const summary = await fundingSummary("ILS", true);
    expect(summary.receivedMinor).toBe(5000);
  });
  it("rejects unsigned, tampered and stale webhooks without recording anything", async () => {
    const { body, signature } = ev({ id: "evt_bad", providerRef: "sbx_bad" });
    expect((await post(body, null)).status).toBe(401);
    expect((await post(body.replace("5000", "999999"), signature)).status).toBe(401);
    const stale = sandbox().buildEvent({ type: "payment.received", providerRef: "sbx_bad", kind: "one_time", amountMinor: 5000, currency: "ILS", occurredAt: "2026-12-17T10:00:00.000Z" }, Date.now() - 3_600_000);
    expect((await post(stale.body, stale.signature)).status).toBe(401);
    const rows = await world.db.query("SELECT 1 FROM finance.donations WHERE provider_ref = 'sbx_bad'");
    expect(rows.rows.length).toBe(0);
  });
  it("handles out-of-order delivery: a late payment cannot undo a refund, a late pledge cannot undo a payment", async () => {
    const p = sandbox();
    const run = async (o: Parameters<typeof ev>[0]) => {
      const e = ev(o);
      return applyEvent(p, p.verifyWebhook(e.body, e.signature), e.body);
    };
    await run({ id: "o1", providerRef: "sbx_order", type: "payment.refunded", occurredAt: "2026-12-17T12:00:00.000Z" });
    const late = await run({ id: "o2", providerRef: "sbx_order", type: "payment.received", occurredAt: "2026-12-17T11:00:00.000Z" });
    expect(late).toMatchObject({ status: "refunded", changed: false });
    await run({ id: "o3", providerRef: "sbx_order2", type: "payment.received" });
    const pledge = await run({ id: "o4", providerRef: "sbx_order2", type: "checkout.pledged" });
    expect(pledge).toMatchObject({ status: "received", changed: false });
    const failThenPay = await run({ id: "o5", providerRef: "sbx_order3", type: "payment.failed" });
    expect(failThenPay.status).toBe("failed");
    expect((await run({ id: "o6", providerRef: "sbx_order3", type: "payment.received" })).status).toBe("received");
  });
  it("keeps pledged, received, refunded and sandbox money separate, and finance free of user links", async () => {
    const all = await fundingSummary("ILS", true);
    const live = await fundingSummary("ILS", false);
    expect(all.refundedMinor).toBe(5000);
    expect(all.netReceivedMinor).toBe(all.receivedMinor - all.refundedMinor);
    expect(live.receivedMinor).toBe(0); // sandbox donations are never counted as real money
    expect(all.sandboxOnly).toBe(true);
    const fks = await world.db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.table_constraints WHERE table_schema = 'finance' AND constraint_type = 'FOREIGN KEY'");
    expect(fks.rows[0]!.n).toBe(0);
    const cols = await world.db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_schema = 'finance'");
    expect(cols.rows.filter((c) => /account|session|user|card|pan|cvv|email|ip/i.test(c.column_name))).toEqual([]);
  });
  it("creates a hosted checkout with no card data and refuses when payments are switched off", async () => {
    const ok = await checkout(jsonRequest("/api/donate/checkout", { kind: "one_time", amountMinor: 5000, currency: "ILS", idempotencyKey: "idem-key-0000000001" }));
    expect(ok.status).toBe(200);
    expect(((await ok.json()) as { checkoutUrl: string; sandbox: boolean }).sandbox).toBe(true);
    reconfigure({ FLAG_PAYMENTS: "false" });
    expect((await checkout(jsonRequest("/api/donate/checkout", { kind: "one_time", amountMinor: 5000, currency: "ILS", idempotencyKey: "idem-key-0000000002" }))).status).toBe(503);
    expect((await post("{}", "t=1,v1=x")).status).toBe(503);
    reconfigure({});
  });
});

describe("admin: identity, roles, MFA, re-authentication, audit", () => {
  const password = "a-long-admin-password-1";
  let owner: { secret: string };
  const signIn = async (email: string, pw = password): Promise<{ token: string; identity: AdminIdentity; secret: string }> => {
    const login = await adminLogin(email, pw);
    if (!login.ok) throw new Error(`login failed: ${login.reason}`);
    const row = await world.db.query<{ totp_secret_enc: string }>("SELECT totp_secret_enc FROM admin_users WHERE email = $1", [email]);
    const secret = decryptField(row.rows[0]!.totp_secret_enc, `admin-totp:${email}`);
    expect((await adminFromToken(login.token))!.mfaPassed).toBe(false);
    expect(await adminVerifyTotp(login.token, totpCode(secret))).toBe(true);
    return { token: login.token, identity: (await adminFromToken(login.token))!, secret };
  };
  const act = (token: string | null, action: string, input: unknown) => adminAction(jsonRequest("/api/admin/action", { action, input }, token ? { cookie: `${ADMIN_COOKIE}=${token}` } : {}));

  beforeAll(async () => {
    owner = { secret: (await createAdmin("owner@example.org", password, "owner")).totpSecret };
    await createAdmin("editor@example.org", password, "content_reviewer");
    await createAdmin("finance@example.org", password, "finance");
    await createAdmin("safety@example.org", password, "safety_reviewer");
  });

  it("has no default accounts and stores neither passwords nor TOTP secrets in clear", async () => {
    const rows = await world.db.query<{ email: string; password_hash: string; totp_secret_enc: string }>("SELECT email, password_hash, totp_secret_enc FROM admin_users");
    expect(rows.rows.map((r) => r.email).sort()).toEqual(["editor@example.org", "finance@example.org", "owner@example.org", "safety@example.org"]);
    for (const r of rows.rows) {
      expect(r.password_hash).not.toContain(password);
      expect(r.totp_secret_enc).not.toContain(owner.secret);
    }
    await expect(createAdmin("weak@example.org", "short", "owner")).rejects.toThrow();
  });
  it("denies a guest, a wrong password, a session without MFA, and locks after repeated failures", async () => {
    expect((await act(null, "flag.set", { key: "voice", enabled: false })).status).toBe(401);
    expect((await adminLogin("owner@example.org", "wrong")).ok).toBe(false);
    const half = await adminLogin("owner@example.org", password);
    if (!half.ok) throw new Error("expected password step to pass");
    expect((await act(half.token, "incident.open", { kind: "test", severity: "low", summary: "mfa not passed yet" })).status).toBe(401);
    expect(await adminVerifyTotp(half.token, "000000")).toBe(false);
    await createAdmin("lock@example.org", password, "auditor");
    for (let i = 0; i < 5; i++) await adminLogin("lock@example.org", "wrong-password");
    expect(await adminLogin("lock@example.org", password)).toMatchObject({ ok: false, reason: "locked" });
  });
  it("enforces roles on the server: an editor cannot reach finance, flags or exports", async () => {
    const editor = await signIn("editor@example.org");
    expect((await act(editor.token, "budget.set", { month: "2026-12-01", capUsd: 50 })).status).toBe(403);
    expect((await act(editor.token, "flag.set", { key: "voice", enabled: false })).status).toBe(403);
    expect((await act(editor.token, "grant.add", { funder: "Fund", stage: "prospect", amountMinor: 100, currency: "ILS" })).status).toBe(403);
    expect((await adminExport(new Request("http://localhost:3000/api/admin/export?metric=session_started", { headers: { cookie: `${ADMIN_COOKIE}=${editor.token}` } }))).status).toBe(403);
    expect((await act(editor.token, "article.transition", { slug: "grief", locale: "he", to: "in_review" })).status).toBe(200);
    const finance = await signIn("finance@example.org");
    expect((await act(finance.token, "resource.review", { id: "il-mda-101", decision: "approved", verifiedOn: "2026-12-17", expiresOn: "2027-03-01" })).status).toBe(403);
  });
  it("requires a fresh password and code for sensitive changes, then records history and audit", async () => {
    const o = await signIn("owner@example.org");
    await world.db.query("UPDATE admin_sessions SET reauth_at = now() - interval '10 minutes'");
    const blocked = await act(o.token, "flag.set", { key: "voice", enabled: false });
    expect(blocked.status).toBe(403);
    expect(((await blocked.json()) as { error: { code: string } }).error.code).toBe("reauth_required");
    expect(await adminReauth(o.identity, "wrong", totpCode(o.secret))).toBe(false);
    expect(await adminReauth(o.identity, password, totpCode(o.secret))).toBe(true);
    expect((await act(o.token, "flag.set", { key: "voice", enabled: false })).status).toBe(200);
    expect((await getFlags(0)).voice).toBe(false);
    expect((await act(o.token, "flag.set", { key: "voice", enabled: true })).status).toBe(200);
    const hist = await world.db.query<{ old_value: string | null; new_value: string }>("SELECT old_value, new_value FROM config_history WHERE key = 'flag:voice' ORDER BY id");
    expect(hist.rows.map((h) => h.new_value)).toEqual(["false", "true"]);
    // Environment-locked switches cannot be opened from the console.
    expect((await act(o.token, "flag.set", { key: "live_payments", enabled: true })).status).toBe(200);
    expect((await getFlags(0)).live_payments).toBe(false);
    expect((await getFlags(0)).realtime_voice).toBe(false);
  });
  it("shows the authenticator key only until the first successful code, and can bootstrap the first owner only", async () => {
    await createAdmin("fresh@example.org", password, "auditor");
    const first = await adminLogin("fresh@example.org", password);
    if (!first.ok) throw new Error("expected password step to pass");
    expect(first.enroll?.secret).toMatch(/^[A-Z2-7]{16,}$/);
    expect(first.enroll?.otpauthUrl).toContain("otpauth://totp/");
    expect((await adminLogin("fresh@example.org", "wrong-password")).ok).toBe(false); // never without the password
    expect(await adminVerifyTotp(first.token, totpCode(first.enroll!.secret))).toBe(true);
    const second = await adminLogin("fresh@example.org", password);
    expect(second.ok && second.enroll).toBeNull();
    // Bootstrap from the environment works only while the admin table is empty.
    expect(await bootstrapOwner(world.db, { ADMIN_BOOTSTRAP_EMAIL: "boot@example.org", ADMIN_BOOTSTRAP_PASSWORD: password })).toContain("skipped");
    expect(await bootstrapOwner(world.db, {})).toContain("not requested");
    expect((await world.db.query("SELECT 1 FROM admin_users WHERE email = 'boot@example.org'")).rows.length).toBe(0);
    await expect(createAdmin("short@example.org", "elevenchars", "owner")).rejects.toThrow(/12/);
  });
  it("moves a whole language one review step at a time, recording who did it, and never skips a step", async () => {
    const e = await signIn("editor@example.org");
    const f = await signIn("finance@example.org");
    const hebrewBefore = (await visibleArticles("he")).map((a) => `${a.slug}:${a.status}`).sort();
    expect((await act(f.token, "article.bulk", { locale: "en", from: "draft", confirm: true })).status).toBe(403);
    expect((await act(e.token, "article.bulk", { locale: "en", from: "draft" })).status).toBe(400); // explicit confirmation required
    const drafts = (await visibleArticles("en")).filter((a) => a.status === "draft").length;
    expect(drafts).toBeGreaterThan(0);
    const bulk = async (from: string) => ((await (await act(e.token, "article.bulk", { locale: "en", from, confirm: true })).json()) as { result: { moved: number; to: string } }).result;
    expect(await bulk("draft")).toEqual({ moved: drafts, to: "in_review" });
    // One press publishes nothing: drafts became "in review", and publishing needs two more deliberate steps.
    expect((await visibleArticles("en")).some((a) => a.status === "published")).toBe(false);
    expect(await bulk("in_review")).toEqual({ moved: drafts, to: "approved" });
    expect(await bulk("approved")).toEqual({ moved: drafts, to: "published" });
    const published = (await visibleArticles("en")).filter((a) => a.status === "published");
    expect(published.length).toBe(drafts);
    for (const a of published) expect(a.reviewer).toBe("editor@example.org");
    // Another language is untouched.
    expect((await visibleArticles("he")).map((a) => `${a.slug}:${a.status}`).sort()).toEqual(hebrewBefore);
  });
  it("publishes every guide without a review record when the owner makes that the default, and a withdrawal still holds", async () => {
    const e = await signIn("editor@example.org");
    reconfigure({ ARTICLES_DEFAULT_STATUS: "published" });
    try {
      const ru = await visibleArticles("ru");
      expect(ru.length).toBeGreaterThan(20);
      expect(ru.every((a) => a.status === "published" && a.reviewer === null)).toBe(true);
      // Withdrawing one guide still works and is kept.
      expect((await act(e.token, "article.transition", { slug: "anger", locale: "ru", to: "withdrawn" })).status).toBe(200);
      expect((await visibleArticles("ru")).some((a) => a.slug === "anger")).toBe(false);
      expect((await visibleArticles("ru")).length).toBe(ru.length - 1);
    } finally {
      reconfigure({});
    }
    // With the default left at draft, a guide without a review record is a draft again.
    expect((await visibleArticles("he")).some((a) => a.status === "draft")).toBe(true);
  });
  it("can run without the second factor only where the operator switched it off, and never in production", async () => {
    reconfigure({ ADMIN_MFA_REQUIRED: "false" });
    try {
      expect((await adminLogin("owner@example.org", "wrong-password")).ok).toBe(false);
      const login = await adminLogin("owner@example.org", password);
      if (!login.ok) throw new Error("expected sign-in to pass");
      expect(login.mfaPending).toBe(false);
      expect(login.enroll).toBeNull();
      const identity = (await adminFromToken(login.token))!;
      expect(identity.mfaPassed).toBe(true);
      expect((await act(login.token, "incident.open", { kind: "test", severity: "low", summary: "signed in with the password alone" })).status).toBe(200);
      // A sensitive change still needs the password again.
      await world.db.query("UPDATE admin_sessions SET reauth_at = now() - interval '10 minutes'");
      expect((await act(login.token, "flag.set", { key: "memory", enabled: true })).status).toBe(403);
      expect(await adminReauth(identity, "wrong-password", "")).toBe(false);
      expect(await adminReauth(identity, password, "")).toBe(true);
      const audit = await world.db.query<{ detail: { second_factor?: boolean } }>("SELECT detail FROM audit_events WHERE action = 'admin.login' ORDER BY id DESC LIMIT 1");
      expect(audit.rows[0]!.detail.second_factor).toBe(false);
    } finally {
      reconfigure({});
    }
    // With the default setting a password alone opens nothing.
    const half = await adminLogin("owner@example.org", password);
    expect(half.ok && half.mfaPending).toBe(true);
    expect(half.ok && (await adminFromToken(half.token))!.mfaPassed).toBe(false);
  });
  it("lets an owner choose the model order among configured providers only, with history, and fails over before any text", async () => {
    const o = await signIn("owner@example.org");
    // Simulation: nothing can be selected.
    expect((await act(o.token, "model.priority.set", { first: "openai" })).status).toBe(400);
    reconfigure({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "test-key", OPENAI_CHAT_MODEL: "model-a", ANTHROPIC_API_KEY: "test-key", ANTHROPIC_MODEL: "model-b" });
    resetModelPriority();
    try {
      expect(configuredLlms()).toEqual(["openai", "anthropic"]);
      expect(await getModelPriority(0)).toEqual(["openai"]); // the deploy-time default: no silent failover
      expect((await act(o.token, "model.priority.set", { first: "xai" })).status).toBe(400); // no key, no model
      expect((await act(o.token, "model.priority.set", { first: "openai", second: "openai" })).status).toBe(400);
      const e = await signIn("editor@example.org");
      expect((await act(e.token, "model.priority.set", { first: "anthropic" })).status).toBe(403);
      expect((await act(o.token, "model.priority.set", { first: "anthropic", second: "openai" })).status).toBe(200);
      expect(await getModelPriority(0)).toEqual(["anthropic", "openai"]);
      const hist = await world.db.query<{ new_value: string }>("SELECT new_value FROM config_history WHERE key = 'setting:llm_priority' ORDER BY id");
      expect(hist.rows.map((h) => h.new_value)).toEqual(['["anthropic","openai"]']);
      // A provider that disappears from the environment drops out of the order.
      expect(resolvePriority(["xai", "anthropic", "anthropic", "nonsense"])).toEqual(["anthropic"]);

      const calls: string[] = [];
      const stub = (id: string, mode: "ok" | "fail_first" | "fail_mid"): LlmProvider => ({
        id,
        simulated: false,
        async *streamChat() {
          calls.push(id);
          if (mode === "fail_first") throw new ProviderError(id, "unavailable");
          yield { type: "delta", text: `from ${id}.` };
          if (mode === "fail_mid") throw new ProviderError(id, "unavailable");
          yield { type: "usage", records: [{ provider: id, unit: "llm_output_tokens", quantity: 3 }] };
        },
      });
      const req = { system: "s", messages: [], maxOutputTokens: 10, signal: new AbortController().signal };
      const collect = async (llm: LlmProvider) => {
        const out: string[] = [];
        for await (const ev of llm.streamChat(req)) out.push(ev.type === "delta" ? ev.text : `usage:${ev.records[0]!.provider}`);
        return out;
      };
      // First provider fails before any text: the second answers, and usage carries the second provider's id.
      expect(await collect(new RoutedLlm("openai", { anthropic: stub("anthropic", "fail_first"), openai: stub("openai", "ok") }))).toEqual(["from openai.", "usage:openai"]);
      expect(calls).toEqual(["anthropic", "openai"]);
      // A failure after text has started is not retried on another model (no second, different answer).
      calls.length = 0;
      await expect(collect(new RoutedLlm("openai", { anthropic: stub("anthropic", "fail_mid"), openai: stub("openai", "ok") }))).rejects.toThrow();
      expect(calls).toEqual(["anthropic"]);
    } finally {
      await world.db.query("DELETE FROM app_settings");
      resetModelPriority();
      reconfigure({});
    }
  });
  it("lets only a human reviewer approve directory entries, countries and articles", async () => {
    const o = await signIn("owner@example.org");
    const s = await signIn("safety@example.org");
    for (const id of ["il-mda-101", "il-police-100", "il-eran-1201"]) expect((await act(s.token, "resource.review", { id, decision: "approved", verifiedOn: "2026-12-17", expiresOn: "2027-03-01" })).status).toBe(200);
    expect((await act(s.token, "resource.review", { id: "il-mda-101", decision: "approved", verifiedOn: "2020-01-01", expiresOn: "2020-06-01" })).status).toBe(400);
    expect((await act(s.token, "country.set", { country: "IL", status: "approved", evidenceUrl: "https://example.org/e" })).status).toBe(403);
    expect((await act(o.token, "country.set", { country: "IL", status: "approved" })).status).toBe(400); // evidence required
    expect((await act(o.token, "country.set", { country: "US", status: "review_candidate" })).status).toBe(400); // no verified resources
    expect((await act(o.token, "country.set", { country: "IL", status: "approved", evidenceUrl: "https://example.org/approval" })).status).toBe(200);
    const overlay = await resourceOverlay(0);
    expect(overlay.status!["il-mda-101"]).toBe("approved");
    expect(overlay.reviewer!["il-mda-101"]).toBe("safety@example.org");
    expect(countryActivation("IL", overlay, new Date("2026-12-20"), "production").active).toBe(true);
    // Article workflow: no skipping review.
    const e = await signIn("editor@example.org");
    expect((await act(e.token, "article.transition", { slug: "sleep", locale: "he", to: "published" })).status).toBe(409);
    for (const to of ["in_review", "approved", "published"]) expect((await act(e.token, "article.transition", { slug: "sleep", locale: "he", to })).status).toBe(200);
    const visible = await visibleArticles("he");
    expect(visible.find((a) => a.slug === "sleep")).toMatchObject({ status: "published", reviewer: "editor@example.org" });
    expect((await act(e.token, "article.transition", { slug: "sleep", locale: "he", to: "withdrawn" })).status).toBe(200);
    expect((await visibleArticles("he")).some((a) => a.slug === "sleep")).toBe(false);
  });
  it("keeps a tamper-evident audit trail without secrets", async () => {
    await audit({ actor: "tester", actorRole: "owner", action: "test.secret_detail", detail: { password: "hunter2", api_key: "k", note: "fine" } });
    const chain = await verifyAuditChain();
    expect(chain.ok).toBe(true);
    expect(chain.count).toBeGreaterThan(8);
    const all = await world.db.query<{ detail: unknown; action: string }>("SELECT detail, action FROM audit_events");
    const text = JSON.stringify(all.rows);
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain(password);
    expect(text).toContain("[redacted]");
    for (const a of ["admin.create", "admin.login", "flag.set", "resource.review", "country.set", "article.transition", "report.export"]) {
      if (a === "report.export") continue;
      expect(all.rows.some((r) => r.action === a), a).toBe(true);
    }
    await world.db.query("UPDATE audit_events SET action = 'tampered' WHERE id = (SELECT min(id) + 2 FROM audit_events)");
    expect((await verifyAuditChain()).ok).toBe(false);
  });
  it("declares one permission and one schema for every admin action", () => {
    for (const [name, def] of Object.entries(ACTIONS)) {
      expect(def.permission, name).toBeTruthy();
      expect(def.schema.safeParse({ nonsense: true }).success, name).toBe(name === "prompt.review" ? false : false);
    }
    expect(typeof runAction).toBe("function");
  });
});

describe("budget caps, price versions and alerts", () => {
  it("meters priced usage, fires each threshold alert once, and exposes no vendor price in code", async () => {
    const now = new Date();
    const month = `${now.toISOString().slice(0, 7)}-01`;
    reconfigure({ LLM_PROVIDER: "openai", OPENAI_API_KEY: "k", OPENAI_CHAT_MODEL: "m" });
    expect((await budgetStatus(world.db)).level).toBe("no_budget");
    await world.db.query("INSERT INTO budgets (period_month, provider, cap_micro_usd, approved_by) VALUES ($1::date,'*',10000000,'owner@example.org')", [month]);
    await recordUsage([{ provider: "openai", unit: "llm_output_tokens", quantity: 1_000_000 }], false, now, world.db);
    let unpriced = await world.db.query<{ total: number }>("SELECT COALESCE(SUM(value),0) AS total FROM usage_buckets WHERE metric = 'unpriced_usage'");
    expect(Number(unpriced.rows[0]!.total)).toBe(1); // counted, flagged, never guessed
    expect((await budgetStatus(world.db)).spentMicroUsd).toBe(0);
    await world.db.query("INSERT INTO pricing_versions (provider, unit, price_micro_usd, per_units, effective_from, source_url) VALUES ('openai','llm_output_tokens',6000000,1000000,$1::date,'https://example.org/prices')", [month]);
    const { clearPriceCache } = await import("@/reporting/metrics");
    clearPriceCache();
    await recordUsage([{ provider: "openai", unit: "llm_output_tokens", quantity: 1_000_000 }], false, now, world.db);
    const s = await budgetStatus(world.db);
    expect(s.spentMicroUsd).toBe(6_000_000);
    expect(s.level).toBe("notice_50");
    await recordUsage([{ provider: "openai", unit: "llm_output_tokens", quantity: 600_000 }], false, now, world.db);
    expect((await budgetStatus(world.db)).level).toBe("restricted_90");
    await budgetStatus(world.db);
    const alerts = await world.db.query<{ threshold_pct: number }>("SELECT threshold_pct FROM budget_alerts ORDER BY threshold_pct");
    expect(alerts.rows.map((a) => a.threshold_pct)).toEqual([50, 75, 90]);
    unpriced = await world.db.query<{ total: number }>("SELECT COALESCE(SUM(value),0) AS total FROM usage_buckets WHERE metric = 'unpriced_usage'");
    expect(Number(unpriced.rows[0]!.total)).toBe(1);
    reconfigure({});
    expect((await budgetStatus(world.db)).level).toBe("simulated");
  });
});
