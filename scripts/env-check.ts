import { EnvError, validateEnv, isSimulated } from "../src/config/env";

/** Validates the current environment and prints variable NAMES only, never values. */
try {
  const env = validateEnv(process.env);
  const sim = isSimulated(env);
  console.log(`environment "${env.APP_ENV}" is valid`);
  console.log(`simulated parts: ${sim.parts.length ? sim.parts.join(", ") : "none"}`);
  console.log(`configured secrets: ${["DATABASE_URL", "REDIS_URL", "SESSION_SECRET", "FIELD_ENCRYPTION_KEYS", "OPENAI_API_KEY", "ANTHROPIC_API_KEY", "XAI_API_KEY", "RESEND_API_KEY", "STRIPE_SECRET_KEY", "PAYMENT_WEBHOOK_SECRET", "STAGING_BASIC_AUTH"].filter((k) => Boolean(process.env[k])).join(", ") || "none"}`);
} catch (e) {
  if (e instanceof EnvError) {
    console.error("environment is INVALID:");
    for (const p of e.problems) console.error(`  - ${p}`);
    process.exit(1);
  }
  throw e;
}
