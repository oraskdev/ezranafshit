import { z } from "zod";

/**
 * Environment validation. Every variable is documented by name in .env.example.
 * Production fails closed: fake providers, missing keys or weak secrets abort startup.
 */
const bool = (def: boolean) =>
  z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .transform((v) => (v === undefined || v === "" ? def : v === "true" || v === "1"));

const schema = z.object({
  APP_ENV: z.enum(["development", "test", "staging", "production"]).default("development"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  DATABASE_URL: z.string().optional(),
  REDIS_URL: z.string().optional(),
  SESSION_SECRET: z.string().optional(),
  FIELD_ENCRYPTION_KEYS: z.string().optional(),
  FIELD_ENCRYPTION_ACTIVE_KEY: z.string().optional(),

  LLM_PROVIDER: z.enum(["fake", "openai", "anthropic", "xai"]).default("fake"),
  STT_PROVIDER: z.enum(["fake", "openai"]).default("fake"),
  TTS_PROVIDER: z.enum(["fake", "openai"]).default("fake"),
  SAFETY_EVAL_PROVIDER: z.enum(["none", "fake", "openai", "anthropic", "xai"]).default("none"),
  EMAIL_PROVIDER: z.enum(["fake", "resend"]).default("fake"),
  PAYMENT_PROVIDER: z.enum(["sandbox", "stripe"]).default("sandbox"),

  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().default("https://api.openai.com/v1"),
  OPENAI_CHAT_MODEL: z.string().optional(),
  OPENAI_STT_MODEL: z.string().optional(),
  OPENAI_TTS_MODEL: z.string().optional(),
  OPENAI_REALTIME_MODEL: z.string().optional(),
  OPENAI_MODERATION_MODEL: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  ANTHROPIC_BASE_URL: z.string().url().default("https://api.anthropic.com"),
  ANTHROPIC_MODEL: z.string().optional(),
  XAI_API_KEY: z.string().optional(),
  XAI_BASE_URL: z.string().url().default("https://api.x.ai/v1"),
  XAI_MODEL: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  STRIPE_SECRET_KEY: z.string().optional(),
  PAYMENT_WEBHOOK_SECRET: z.string().optional(),

  STAGING_BASIC_AUTH: z.string().optional(),
  ALLOW_INDEXING: bool(false),
  /**
   * Public pilot: a staging deployment opened to everyone (no sign-in gate) and, with ALLOW_INDEXING, to search
   * engines. Unreviewed drafts stay visible with their draft notice. The production-only release gates do not apply,
   * so the owner's decision to run a public pilot is recorded in docs/DECISIONS.md.
   */
  PUBLIC_PILOT: bool(false),
  /**
   * Status of a guide that has no review record for its current text. "published" (the owner's standing
   * instruction since 2026-12-17) shows every guide as published unless someone withdraws it.
   */
  ARTICLES_DEFAULT_STATUS: z.enum(["draft", "published"]).default("draft"),
  /** Public IndexNow key (8-128 letters, digits or dashes), served at /indexnow.txt. */
  INDEXNOW_KEY: z.string().regex(/^[A-Za-z0-9-]{8,128}$/).optional(),
  /** Second factor for the admin console. On by default; production refuses to start without it. */
  ADMIN_MFA_REQUIRED: bool(true),

  FLAG_NEW_AI_SESSIONS: bool(true),
  FLAG_VOICE: bool(true),
  FLAG_REALTIME_VOICE: bool(false),
  FLAG_MESSAGING: bool(false),
  FLAG_PAYMENTS: bool(false),
  FLAG_LIVE_PAYMENTS: bool(false),
  FLAG_MEMORY: bool(true),
  FLAG_HUMAN_HANDOFF: bool(false),

  MONTHLY_BUDGET_USD: z.coerce.number().min(0).default(0),
  CONTINUITY_RESERVE_PCT: z.coerce.number().min(0).max(50).default(10),
  GUEST_INACTIVITY_MINUTES: z.coerce.number().int().min(1).max(240).default(30),
  GUEST_MAX_SESSION_MINUTES: z.coerce.number().int().min(5).max(720).default(180),
  LIVE_EVAL_MAX_USD: z.coerce.number().min(0).default(0),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
});

export type Env = z.infer<typeof schema>;

export class EnvError extends Error {
  constructor(public readonly problems: string[]) {
    super(`Invalid environment: ${problems.join("; ")}`);
  }
}

const DEV_SESSION_SECRET = "dev-only-session-secret-not-for-production-0000000000";
// 32 zero bytes, base64. Only ever used outside staging/production.
const DEV_FIELD_KEY = "dev:AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

export function validateEnv(raw: Record<string, string | undefined>): Env {
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new EnvError(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
  const env = parsed.data;
  const problems: string[] = [];
  const strict = env.APP_ENV === "production" || env.APP_ENV === "staging";

  if (strict) {
    if (!env.DATABASE_URL) problems.push("DATABASE_URL is required");
    if (!env.SESSION_SECRET || env.SESSION_SECRET.length < 32)
      problems.push("SESSION_SECRET must be at least 32 characters");
    if (env.SESSION_SECRET === DEV_SESSION_SECRET) problems.push("SESSION_SECRET must not be the development default");
    if (!env.FIELD_ENCRYPTION_KEYS) problems.push("FIELD_ENCRYPTION_KEYS is required");
    if (env.FIELD_ENCRYPTION_KEYS === DEV_FIELD_KEY) problems.push("FIELD_ENCRYPTION_KEYS must not be the development default");
    if (!env.APP_BASE_URL.startsWith("https://")) problems.push("APP_BASE_URL must use https");
  }
  if (env.PUBLIC_PILOT && env.APP_ENV !== "staging") problems.push("PUBLIC_PILOT applies to staging only");
  if (env.APP_ENV === "staging" && env.PUBLIC_PILOT) {
    // Open to the public: the same provider rules as production.
    if (env.LLM_PROVIDER === "fake") problems.push("LLM_PROVIDER=fake is rejected in a public pilot");
    if (env.FLAG_VOICE && (env.STT_PROVIDER === "fake" || env.TTS_PROVIDER === "fake")) problems.push("fake speech providers are rejected in a public pilot while voice is enabled");
    if (env.SAFETY_EVAL_PROVIDER === "fake" || env.SAFETY_EVAL_PROVIDER === "none") problems.push("a real SAFETY_EVAL_PROVIDER is required in a public pilot");
  }
  if (env.APP_ENV === "staging") {
    if (!env.PUBLIC_PILOT && (!env.STAGING_BASIC_AUTH || !/^[^:]{3,}:.{12,}$/.test(env.STAGING_BASIC_AUTH)))
      problems.push("STAGING_BASIC_AUTH (user:password, password >= 12 chars) is required for staging");
    if (env.ALLOW_INDEXING && !env.PUBLIC_PILOT) problems.push("ALLOW_INDEXING must be false on a private staging site");
    if (env.FLAG_LIVE_PAYMENTS) problems.push("FLAG_LIVE_PAYMENTS must be false on staging");
  }
  if (env.APP_ENV === "production") {
    if (!env.REDIS_URL) problems.push("REDIS_URL is required in production");
    if (env.LLM_PROVIDER === "fake") problems.push("LLM_PROVIDER=fake is rejected in production");
    if (!env.ADMIN_MFA_REQUIRED) problems.push("ADMIN_MFA_REQUIRED=false is rejected in production");
    if (env.FLAG_VOICE && env.STT_PROVIDER === "fake") problems.push("STT_PROVIDER=fake is rejected in production while voice is enabled");
    if (env.FLAG_VOICE && env.TTS_PROVIDER === "fake") problems.push("TTS_PROVIDER=fake is rejected in production while voice is enabled");
    if (env.SAFETY_EVAL_PROVIDER === "fake") problems.push("SAFETY_EVAL_PROVIDER=fake is rejected in production");
    if (env.SAFETY_EVAL_PROVIDER === "none") problems.push("SAFETY_EVAL_PROVIDER must be configured in production (missing safety configuration fails closed)");
    if (env.FLAG_MESSAGING && env.EMAIL_PROVIDER === "fake") problems.push("EMAIL_PROVIDER=fake is rejected in production while messaging is enabled");
    if (env.FLAG_PAYMENTS && env.PAYMENT_PROVIDER === "sandbox") problems.push("PAYMENT_PROVIDER=sandbox is rejected in production while payments are enabled");
    if (env.FLAG_REALTIME_VOICE) problems.push("FLAG_REALTIME_VOICE is restricted to synthetic testing and rejected in production");
  }
  const needs = (cond: boolean, name: keyof Env) => {
    if (cond && !env[name]) problems.push(`${name} is required for the selected provider`);
  };
  const usesOpenAI = env.LLM_PROVIDER === "openai" || env.STT_PROVIDER === "openai" || env.TTS_PROVIDER === "openai" || env.SAFETY_EVAL_PROVIDER === "openai";
  needs(usesOpenAI, "OPENAI_API_KEY");
  needs(env.LLM_PROVIDER === "openai", "OPENAI_CHAT_MODEL");
  needs(env.STT_PROVIDER === "openai", "OPENAI_STT_MODEL");
  needs(env.TTS_PROVIDER === "openai", "OPENAI_TTS_MODEL");
  needs(env.LLM_PROVIDER === "anthropic" || env.SAFETY_EVAL_PROVIDER === "anthropic", "ANTHROPIC_API_KEY");
  needs(env.LLM_PROVIDER === "anthropic" || env.SAFETY_EVAL_PROVIDER === "anthropic", "ANTHROPIC_MODEL");
  needs(env.LLM_PROVIDER === "xai" || env.SAFETY_EVAL_PROVIDER === "xai", "XAI_API_KEY");
  needs(env.LLM_PROVIDER === "xai" || env.SAFETY_EVAL_PROVIDER === "xai", "XAI_MODEL");
  needs(env.EMAIL_PROVIDER === "resend", "RESEND_API_KEY");
  needs(env.PAYMENT_PROVIDER === "stripe", "STRIPE_SECRET_KEY");
  needs(env.FLAG_PAYMENTS, "PAYMENT_WEBHOOK_SECRET");
  if (env.FLAG_LIVE_PAYMENTS && env.PAYMENT_PROVIDER === "sandbox") problems.push("FLAG_LIVE_PAYMENTS cannot be enabled with the sandbox provider");

  if (problems.length > 0) throw new EnvError(problems);

  if (!strict) {
    env.SESSION_SECRET ??= DEV_SESSION_SECRET;
    env.FIELD_ENCRYPTION_KEYS ??= DEV_FIELD_KEY;
  }
  return env;
}

declare global {
  var __hfyEnv: Env | undefined;
}

export function getEnv(): Env {
  if (!globalThis.__hfyEnv) globalThis.__hfyEnv = validateEnv(process.env);
  return globalThis.__hfyEnv;
}

/** Test helper: replace the cached environment. */
export function setEnvForTests(overrides: Record<string, string | undefined>): Env {
  globalThis.__hfyEnv = validateEnv({ APP_ENV: "test", ...overrides });
  return globalThis.__hfyEnv;
}

export function isSimulated(env: Env = getEnv()): { any: boolean; parts: string[] } {
  const parts: string[] = [];
  if (env.LLM_PROVIDER === "fake") parts.push("llm");
  if (env.STT_PROVIDER === "fake") parts.push("stt");
  if (env.TTS_PROVIDER === "fake") parts.push("tts");
  if (env.EMAIL_PROVIDER === "fake") parts.push("email");
  if (env.PAYMENT_PROVIDER === "sandbox") parts.push("payments");
  return { any: parts.length > 0, parts };
}
