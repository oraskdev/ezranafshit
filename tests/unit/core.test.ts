import { describe, expect, it } from "vitest";
import { extractPhoneLike } from "@/safety/output";
import { EnvError, validateEnv } from "@/config/env";
import { base32Decode, base32Encode, decryptField, encryptField, hashPassword, parseKeyRing, totpCode, verifyPassword, verifyTotp } from "@/security/crypto";
import { ILLUSTRATIVE_DEFAULTS, SCENARIO_CALLS_PER_DAY, calculate } from "@/payments/calculator";
import { WebhookError, signPayload, verifySignature, fundedMinutes } from "@/payments";
import { MAX_PERTURBATION, cellNoise, protect } from "@/reporting/reports";
import { setEnvForTests } from "@/config/env";

setEnvForTests({});
import { percentileFromHistogram } from "@/reporting/metrics";
import { decideAdmission, type BudgetStatus } from "@/reporting/budget";
import { can, authorize, ROLE_PERMISSIONS } from "@/admin/auth";

const prod = {
  APP_ENV: "production",
  APP_BASE_URL: "https://example.org",
  DATABASE_URL: "postgres://u:p@db/x",
  REDIS_URL: "redis://cache:6379",
  SESSION_SECRET: "x".repeat(48),
  FIELD_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 7).toString("base64")}`,
  LLM_PROVIDER: "openai",
  STT_PROVIDER: "openai",
  TTS_PROVIDER: "openai",
  SAFETY_EVAL_PROVIDER: "openai",
  OPENAI_API_KEY: "test-key",
  OPENAI_CHAT_MODEL: "m",
  OPENAI_STT_MODEL: "m",
  OPENAI_TTS_MODEL: "m",
};

describe("visibility to search engines and AI assistants", () => {
  it("opens public pages to search and assistant crawlers only in an approved, indexable production, and keeps private screens closed", async () => {
    const { default: robots } = await import("@/app/robots");
    setEnvForTests({});
    expect(robots().rules).toEqual([{ userAgent: "*", disallow: "/" }]);
    setEnvForTests({ ...prod, ALLOW_INDEXING: "true" });
    try {
      const r = robots();
      const rules = r.rules as { userAgent: string | string[]; allow: string[]; disallow: string[] }[];
      expect(r.sitemap).toBe("https://example.org/sitemap.xml");
      expect(rules.flatMap((x) => x.userAgent)).toEqual(expect.arrayContaining(["*", "OAI-SearchBot", "ChatGPT-User", "GPTBot", "PerplexityBot", "ClaudeBot", "Bingbot"]));
      for (const rule of rules) {
        expect(rule.allow).toEqual(expect.arrayContaining(["/", "/help", "/resources", "/llms.txt"]));
        expect(rule.disallow).toEqual(expect.arrayContaining(["/api/", "/chat", "/talk", "/memory", "/admin"]));
      }
    } finally {
      setEnvForTests({});
    }
  });
  it("describes the service honestly to assistants, with no phone numbers and only readable articles", async () => {
    const { GET } = await import("@/app/llms.txt/route");
    const res = await GET();
    expect(res.headers.get("content-type")).toContain("text/markdown");
    const text = await res.text();
    expect(text).toContain("not therapy");
    expect(text).toContain("artificial intelligence");
    expect(text).toContain("/help");
    expect(text).toMatch(/\/resources\/he\/[a-z-]+/);
    expect(extractPhoneLike(text)).toEqual([]);
    expect(text).not.toMatch(/\/(chat|talk|admin|memory)\b/);
  });
});

describe("environment validation fails closed", () => {
  it("refuses a production console without a second factor", () => {
    expect(() => validateEnv({ ...prod, ADMIN_MFA_REQUIRED: "false" })).toThrow(EnvError);
    expect(validateEnv({ ...prod }).ADMIN_MFA_REQUIRED).toBe(true);
  });
  it("accepts a complete production configuration", () => {
    expect(validateEnv(prod).APP_ENV).toBe("production");
  });
  it.each([
    ["fake language model", { LLM_PROVIDER: "fake" }],
    ["fake transcription with voice on", { STT_PROVIDER: "fake" }],
    ["fake synthesis with voice on", { TTS_PROVIDER: "fake" }],
    ["missing safety evaluator", { SAFETY_EVAL_PROVIDER: "none" }],
    ["fake safety evaluator", { SAFETY_EVAL_PROVIDER: "fake" }],
    ["fake e-mail with messaging on", { FLAG_MESSAGING: "true" }],
    ["sandbox payments with payments on", { FLAG_PAYMENTS: "true", PAYMENT_WEBHOOK_SECRET: "s" }],
    ["realtime voice", { FLAG_REALTIME_VOICE: "true" }],
    ["missing cache", { REDIS_URL: undefined }],
    ["short session secret", { SESSION_SECRET: "short" }],
    ["plain http base url", { APP_BASE_URL: "http://example.org" }],
    ["missing provider key", { OPENAI_API_KEY: undefined }],
  ])("rejects production with %s", (_name, over) => {
    expect(() => validateEnv({ ...prod, ...over })).toThrow(EnvError);
  });
  it("requires an access gate and forbids indexing and live payments on staging", () => {
    const staging = { ...prod, APP_ENV: "staging", LLM_PROVIDER: "fake", STT_PROVIDER: "fake", TTS_PROVIDER: "fake", SAFETY_EVAL_PROVIDER: "none" };
    expect(() => validateEnv(staging)).toThrow(/STAGING_BASIC_AUTH/);
    expect(validateEnv({ ...staging, STAGING_BASIC_AUTH: "reviewer:a-long-enough-password" }).APP_ENV).toBe("staging");
    expect(() => validateEnv({ ...staging, STAGING_BASIC_AUTH: "reviewer:a-long-enough-password", ALLOW_INDEXING: "true" })).toThrow(EnvError);
  });
  it("defaults to zero paid spend and fake providers in development", () => {
    const env = validateEnv({});
    expect(env.MONTHLY_BUDGET_USD).toBe(0);
    expect(env.LLM_PROVIDER).toBe("fake");
    expect(env.FLAG_LIVE_PAYMENTS).toBe(false);
    expect(env.FLAG_REALTIME_VOICE).toBe(false);
  });
});

describe("cryptography", () => {
  const ring = parseKeyRing(`k1:${Buffer.alloc(32, 1).toString("base64")},k2:${Buffer.alloc(32, 2).toString("base64")}`, "k2");
  it("encrypts fields with authenticated encryption bound to their owner", () => {
    const ct = encryptField("אמא שלי קוראים לה רות", "memory:acct-1", ring);
    expect(ct).not.toContain("רות");
    expect(ct.split(".")[1]).toBe("k2");
    expect(decryptField(ct, "memory:acct-1", ring)).toBe("אמא שלי קוראים לה רות");
    expect(() => decryptField(ct, "memory:acct-2", ring)).toThrow();
    const tampered = ct.slice(0, -2) + (ct.endsWith("A") ? "B" : "A") + ct.slice(-1);
    expect(() => decryptField(tampered, "memory:acct-1", ring)).toThrow();
  });
  it("still decrypts data written with a retired key after rotation", () => {
    const old = parseKeyRing(`k1:${Buffer.alloc(32, 1).toString("base64")}`);
    const ct = encryptField("x", "a", old);
    expect(decryptField(ct, "a", ring)).toBe("x");
  });
  it("hashes passwords with a salt and verifies them", async () => {
    const h = await hashPassword("correct horse battery");
    expect(h).not.toContain("correct");
    expect(await verifyPassword("correct horse battery", h)).toBe(true);
    expect(await verifyPassword("wrong", h)).toBe(false);
    expect(await hashPassword("correct horse battery")).not.toBe(h);
  });
  it("implements TOTP per RFC 6238 test vectors", () => {
    const secret = base32Encode(Buffer.from("12345678901234567890"));
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
    expect(totpCode(secret, 59_000)).toBe("287082");
    expect(totpCode(secret, 1111111109_000)).toBe("081804");
    expect(verifyTotp(secret, "287082", 59_000 + 30_000)).toBe(true);
    expect(verifyTotp(secret, "287082", 59_000 + 120_000)).toBe(false);
    expect(verifyTotp(secret, "abcdef", 59_000)).toBe(false);
  });
});

describe("cost calculator (illustrative planning assumptions)", () => {
  it("reproduces the brief's worked examples", () => {
    const r100 = calculate(ILLUSTRATIVE_DEFAULTS);
    expect(r100.minutes).toBe(45_000);
    expect([r100.aiLowUsd, r100.aiHighUsd]).toEqual([900, 3600]);
    const r1000 = calculate({ ...ILLUSTRATIVE_DEFAULTS, callsPerDay: 1000 });
    expect([r1000.aiLowUsd, r1000.aiHighUsd]).toEqual([9000, 36000]);
  });
  it("covers every required scenario size and separate editable expense lines", () => {
    expect(SCENARIO_CALLS_PER_DAY).toEqual([100, 500, 1000, 5000, 10000, 100000]);
    const labels = [...ILLUSTRATIVE_DEFAULTS.fixedMonthlyUsd, ...ILLUSTRATIVE_DEFAULTS.variableMonthlyUsd].map((l) => l.label);
    for (const l of ["hosting", "database", "cache", "monitoring", "staffing", "moderation", "legal", "clinical", "insurance", "support"]) expect(labels).toContain(l);
    const withFixed = calculate({ ...ILLUSTRATIVE_DEFAULTS, fixedMonthlyUsd: [{ label: "hosting", lowUsd: 155, highUsd: 530 }] });
    expect(withFixed.totalLowUsd).toBe(900 + 155);
    expect(withFixed.totalHighUsd).toBe(3600 + 530);
  });
  it("never derives funded minutes without a measured cost", () => {
    expect(fundedMinutes(10_000_000, null)).toBeNull();
    expect(fundedMinutes(10_000_000, 0)).toBeNull();
    expect(fundedMinutes(10_000_000, 50_000)).toBe(200);
  });
});

describe("webhook signatures", () => {
  const now = 1_800_000_000_000;
  const body = JSON.stringify({ id: "evt_1" });
  it("accepts a valid signature and rejects tampering, staleness and absence", () => {
    const sig = signPayload("secret", body, now / 1000);
    expect(() => verifySignature("secret", body, sig, now)).not.toThrow();
    expect(() => verifySignature("secret", body + " ", sig, now)).toThrow(WebhookError);
    expect(() => verifySignature("other", body, sig, now)).toThrow(/bad_signature/);
    expect(() => verifySignature("secret", body, sig, now + 10 * 60_000)).toThrow(/stale_timestamp/);
    expect(() => verifySignature("secret", body, null, now)).toThrow(/missing_signature/);
  });
});

describe("disclosure control and percentiles", () => {
  it("suppresses small cells and perturbs filtered or broken-down counts consistently", () => {
    expect(protect(0, { breakdown: true, filtered: false })).toEqual({ value: 0, status: "zero" });
    expect(protect(3, { breakdown: true, filtered: false, cellKey: "a" })).toEqual({ value: null, status: "suppressed" });
    expect(protect(4, { breakdown: false, filtered: true, cellKey: "a" }).status).toBe("suppressed");
    expect(protect(3, { breakdown: false, filtered: false })).toEqual({ value: 3, status: "ok" }); // unfiltered totals stay exact
    const noises = new Set<number>();
    for (let i = 0; i < 60; i++) {
      const n = cellNoise(`cell-${i}`);
      expect(Math.abs(n)).toBeLessThanOrEqual(MAX_PERTURBATION);
      expect(cellNoise(`cell-${i}`)).toBe(n); // same cell, same perturbation: repeating a query averages nothing away
      noises.add(n);
      const shown = protect(60, { breakdown: true, filtered: false, cellKey: `cell-${i}` }).value!;
      expect(Math.abs(shown - 60)).toBeLessThanOrEqual(MAX_PERTURBATION);
      expect(protect(5, { breakdown: true, filtered: false, cellKey: `cell-${i}` }).value!).toBeGreaterThanOrEqual(5);
    }
    expect(noises.size).toBeGreaterThan(2);
  });
  it("estimates percentiles from histogram buckets and reports missing data as null", () => {
    expect(percentileFromHistogram([], 0.5)).toBeNull();
    const rows = [{ le_ms: 300, count: 40 }, { le_ms: 500, count: 80 }, { le_ms: 800, count: 60 }, { le_ms: 1200, count: 30 }, { le_ms: 2000, count: 12 }, { le_ms: 5000, count: 3 }];
    expect(percentileFromHistogram(rows, 0.5)).toBe(500);
    expect(percentileFromHistogram(rows, 0.95)).toBe(2000);
  });
});

describe("budget admission", () => {
  const at = (level: BudgetStatus["level"]): BudgetStatus => ({ capMicroUsd: 100, spentMicroUsd: 0, pct: 0, reserveMicroUsd: 10, paidProviders: level !== "simulated", level });
  it("refuses paid sessions without an approved budget", () => {
    expect(decideAdmission(at("no_budget"), "new_text_session", false)).toMatchObject({ allowed: false, reason: "no_budget_approved" });
  });
  it("restricts expensive voice sessions before exhaustion and prefers the cheaper route", () => {
    expect(decideAdmission(at("restricted_90"), "new_voice_session", false)).toMatchObject({ allowed: false, reason: "voice_restricted" });
    expect(decideAdmission(at("restricted_90"), "new_text_session", false)).toMatchObject({ allowed: true, preferEconomy: true });
    expect(decideAdmission(at("economy_75"), "new_voice_session", false)).toMatchObject({ allowed: true, preferEconomy: true });
  });
  it("keeps active high-risk conversations going inside the bounded reserve only", () => {
    expect(decideAdmission(at("exhausted"), "turn", true).allowed).toBe(true);
    expect(decideAdmission(at("exhausted"), "turn", false).allowed).toBe(false);
    expect(decideAdmission(at("exhausted"), "new_text_session", true).allowed).toBe(false);
    expect(decideAdmission(at("reserve_exhausted"), "turn", true).allowed).toBe(false);
  });
});

describe("role permissions", () => {
  it("keeps finance away from content reviewers and editing away from auditors", () => {
    expect(can("content_reviewer", "view_finance")).toBe(false);
    expect(can("content_reviewer", "review_content")).toBe(true);
    expect(can("auditor", "manage_flags")).toBe(false);
    expect(can("auditor", "view_audit")).toBe(true);
    expect(can("finance", "manage_budget")).toBe(true);
    expect(can("operations", "view_finance")).toBe(false);
    expect(ROLE_PERMISSIONS.owner).toContain("approve_release");
  });
  it("requires MFA and, for sensitive changes, a fresh re-authentication", () => {
    const base = { id: "1", email: "a@b.c", role: "owner" as const, sessionId: "s", mfaPassed: true, reauthAt: null };
    expect(authorize(null, "view_dashboard")).toMatchObject({ ok: false, reason: "unauthenticated" });
    expect(authorize({ ...base, mfaPassed: false }, "view_dashboard")).toMatchObject({ ok: false, reason: "mfa_required" });
    expect(authorize(base, "view_dashboard").ok).toBe(true);
    expect(authorize(base, "manage_flags")).toMatchObject({ ok: false, reason: "reauth_required" });
    expect(authorize({ ...base, reauthAt: Date.now() - 60_000 }, "manage_flags").ok).toBe(true);
    expect(authorize({ ...base, reauthAt: Date.now() - 10 * 60_000 }, "manage_flags")).toMatchObject({ ok: false, reason: "reauth_required" });
    expect(authorize({ ...base, role: "content_reviewer" }, "view_finance")).toMatchObject({ ok: false, reason: "forbidden" });
  });
});

describe("first-visit language", async () => {
  const { fromBrowser } = await import("@/lib/prefs");
  const all = ["he", "ar", "ru", "en"] as const;
  it("is Hebrew in Israel even for an English browser, and follows Arabic or Russian browsers", () => {
    expect(fromBrowser("en-US,en;q=0.9", all, "IL")).toBe("he");
    expect(fromBrowser("en-US,en;q=0.9,he;q=0.8", all, "IL")).toBe("he");
    expect(fromBrowser("ru-RU,ru;q=0.9,en;q=0.8", all, "IL")).toBe("ru");
    expect(fromBrowser("ar,en;q=0.5", all, "IL")).toBe("ar");
    expect(fromBrowser("en-US", all, null)).toBe("he"); // country unknown: Israel first
    expect(fromBrowser(null, all, "IL")).toBe("he");
  });
  it("follows the browser outside Israel", () => {
    expect(fromBrowser("en-GB,en;q=0.9", all, "GB")).toBe("en");
    expect(fromBrowser("fr-FR,fr;q=0.9", all, "FR")).toBe("he");
    expect(fromBrowser("de,ru;q=0.5", all, "DE")).toBe("ru");
  });
});
