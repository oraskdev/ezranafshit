import { setEnvForTests } from "@/config/env";
import { invalidateFlagCache, resetFlagOverrides } from "@/config/flags";
import { createPgliteDb, migrate, setDbForTests, type Db } from "@/db";
import { clearFakeOutbox, setEmailProviderForTests } from "@/contacts/email";
import { setPaymentProviderForTests } from "@/payments";
import { setProvidersForTests } from "@/providers";
import { invalidateBudgetCache } from "@/reporting/budget";
import { clearPriceCache } from "@/reporting/metrics";
import { invalidateOverlay, resetOverlayForTests } from "@/resources/overlay";
import { MemoryStore, setKvForTests } from "@/session/store";

/**
 * Test world: an isolated in-process PostgreSQL (PGlite) with all migrations applied,
 * an in-memory coordination store, fake providers and a clean environment.
 * Everything runs offline and deterministically.
 */
export interface World {
  db: Db;
  kv: MemoryStore;
  close(): Promise<void>;
}

export const TEST_ENV: Record<string, string> = {
  APP_ENV: "test",
  APP_BASE_URL: "http://localhost:3000",
  FLAG_MESSAGING: "true",
  FLAG_PAYMENTS: "true",
  PAYMENT_WEBHOOK_SECRET: "test-webhook-secret-0123456789",
  LOG_LEVEL: "info",
};

export async function createWorld(envOverrides: Record<string, string | undefined> = {}): Promise<World> {
  setEnvForTests({ ...TEST_ENV, ...envOverrides });
  const db = await createPgliteDb();
  await migrate(db, "up");
  setDbForTests(db);
  const kv = new MemoryStore();
  setKvForTests(kv);
  setProvidersForTests(undefined);
  setEmailProviderForTests(undefined);
  setPaymentProviderForTests(undefined);
  clearFakeOutbox();
  resetFlagOverrides();
  resetOverlayForTests();
  globalThis.__hfyRelease = undefined;
  invalidateBudgetCache();
  invalidateOverlay();
  clearPriceCache();
  globalThis.__hfyArticles = undefined;
  return {
    db,
    kv,
    async close() {
      setDbForTests(undefined);
      setKvForTests(undefined);
      await db.close();
    },
  };
}

/** Re-applies environment overrides inside an existing world (flags, providers, app env). */
export function reconfigure(envOverrides: Record<string, string | undefined>): void {
  setEnvForTests({ ...TEST_ENV, ...envOverrides });
  setProvidersForTests(undefined);
  setEmailProviderForTests(undefined);
  setPaymentProviderForTests(undefined);
  invalidateFlagCache();
  invalidateBudgetCache();
  invalidateOverlay();
}

export function jsonRequest(url: string, body: unknown, headers: Record<string, string> = {}, method = "POST"): Request {
  return new Request(`http://localhost:3000${url}`, { method, headers: { "content-type": "application/json", origin: "http://localhost:3000", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
}

export async function readNdjsonResponse(res: Response): Promise<Record<string, unknown>[]> {
  const text = await res.text();
  return text
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l) as Record<string, unknown>);
}

/** Dumps every text-like value in every table, for "this string must not be stored anywhere" assertions. */
export async function dumpAllText(db: Db): Promise<string> {
  const tables = await db.query<{ table_schema: string; table_name: string }>("SELECT table_schema, table_name FROM information_schema.tables WHERE table_schema IN ('public','finance') AND table_type = 'BASE TABLE'");
  let out = "";
  for (const t of tables.rows) {
    const rows = await db.query(`SELECT * FROM "${t.table_schema}"."${t.table_name}"`);
    out += `\n#${t.table_schema}.${t.table_name}\n${JSON.stringify(rows.rows)}`;
  }
  return out;
}

/** Captures everything written to stdout/stderr/console while `fn` runs. */
export async function captureLogs<T>(fn: () => Promise<T>): Promise<{ result: T; logs: string }> {
  const chunks: string[] = [];
  const origOut = process.stdout.write.bind(process.stdout);
  const origErr = process.stderr.write.bind(process.stderr);
  const methods = ["log", "info", "warn", "error", "debug"] as const;
  const orig = Object.fromEntries(methods.map((m) => [m, console[m]])) as Record<(typeof methods)[number], (...a: unknown[]) => void>;
  process.stdout.write = ((c: unknown) => (chunks.push(String(c)), true)) as typeof process.stdout.write;
  process.stderr.write = ((c: unknown) => (chunks.push(String(c)), true)) as typeof process.stderr.write;
  for (const m of methods) console[m] = (...a: unknown[]) => void chunks.push(a.map(String).join(" "));
  try {
    const result = await fn();
    await new Promise((r) => setTimeout(r, 30));
    return { result, logs: chunks.join("\n") };
  } finally {
    process.stdout.write = origOut;
    process.stderr.write = origErr;
    for (const m of methods) console[m] = orig[m];
  }
}
