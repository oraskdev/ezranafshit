import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { getEnv } from "@/config/env";

export interface QueryResult<T> {
  rows: T[];
  rowCount: number;
}
export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}
export interface Db extends Queryable {
  kind: "pg" | "pglite";
  exec(sql: string): Promise<void>;
  tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

export async function createPgDb(connectionString: string, opts: { schema?: string; max?: number } = {}): Promise<Db> {
  const pg = await import("pg");
  const Pool = pg.default?.Pool ?? pg.Pool;
  const types = pg.default?.types ?? pg.types;
  // numeric and bigint come back as JS numbers; all monetary values are stored as integer minor units.
  types.setTypeParser(1700, (v: string) => Number(v));
  types.setTypeParser(20, (v: string) => Number(v));
  const needsSsl = /sslmode=require/.test(connectionString) || /render\.com|supabase\.co/.test(connectionString);
  const pool = new Pool({
    connectionString,
    max: opts.max ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
    // Certificates are verified. DATABASE_SSL_NO_VERIFY=true is an explicit, documented escape hatch.
    ssl: needsSsl ? { rejectUnauthorized: process.env.DATABASE_SSL_NO_VERIFY !== "true" } : undefined,
    options: opts.schema ? `-c search_path=${opts.schema}` : undefined,
  });
  const wrap = (r: { rows: unknown[]; rowCount: number | null }) => ({ rows: r.rows as never[], rowCount: r.rowCount ?? 0 });
  return {
    kind: "pg",
    async query(sql, params) {
      return wrap(await pool.query(sql, params as unknown[]));
    },
    async exec(sql) {
      await pool.query(sql);
    },
    async tx(fn) {
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        const out = await fn({ query: async (sql, params) => wrap(await client.query(sql, params as unknown[])) });
        await client.query("COMMIT");
        return out;
      } catch (e) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw e;
      } finally {
        client.release();
      }
    },
    async close() {
      await pool.end();
    },
  };
}

export async function createPgliteDb(dataDir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  const db = dataDir ? new PGlite(dataDir) : new PGlite();
  await db.waitReady;
  const num = (v: unknown) => v;
  void num;
  const wrap = (r: { rows: unknown[]; affectedRows?: number }) => ({
    rows: r.rows as never[],
    rowCount: r.affectedRows ?? r.rows.length,
  });
  const parsers = { 1700: (v: string) => Number(v), 20: (v: string) => Number(v) };
  return {
    kind: "pglite",
    async query(sql, params) {
      return wrap(await db.query(sql, params as unknown[], { parsers }));
    },
    async exec(sql) {
      await db.exec(sql);
    },
    async tx(fn) {
      return (await db.transaction(async (t) =>
        fn({ query: async (sql, params) => wrap(await t.query(sql, params as unknown[], { parsers })) }),
      )) as never;
    },
    async close() {
      await db.close();
    },
  };
}

declare global {
  var __hfyDb: Promise<Db> | undefined;
}

/** Process-wide database handle. Development without DATABASE_URL uses an in-process PGlite instance. */
export function getDb(): Promise<Db> {
  if (!globalThis.__hfyDb) {
    const env = getEnv();
    const url = env.DATABASE_URL;
    globalThis.__hfyDb = (async () => {
      if (!url || url.startsWith("pglite:")) {
        if (env.APP_ENV === "production" || env.APP_ENV === "staging") throw new Error("PGlite is not allowed outside development/test");
        const dir = url && url !== "pglite:memory" ? url.slice("pglite:".length) : undefined;
        const db = await createPgliteDb(dir);
        await migrate(db, "up");
        return db;
      }
      return createPgDb(url);
    })();
  }
  return globalThis.__hfyDb;
}

export function setDbForTests(db: Db | undefined): void {
  globalThis.__hfyDb = db ? Promise.resolve(db) : undefined;
}

// ---- Migrations ----
export interface Migration {
  version: string;
  up: string;
  down: string;
}

export function loadMigrations(dir = path.join(process.cwd(), "migrations")): Migration[] {
  const files = readdirSync(dir).filter((f) => f.endsWith(".up.sql")).sort();
  return files.map((f) => {
    const version = f.replace(/\.up\.sql$/, "");
    return {
      version,
      up: readFileSync(path.join(dir, f), "utf8"),
      down: readFileSync(path.join(dir, `${version}.down.sql`), "utf8"),
    };
  });
}

export async function appliedMigrations(db: Db): Promise<string[]> {
  await db.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())");
  const r = await db.query<{ version: string }>("SELECT version FROM schema_migrations ORDER BY version");
  return r.rows.map((x) => x.version);
}

/** Applies all pending migrations ("up") or reverts the latest `steps` migrations ("down"). */
export async function migrate(db: Db, direction: "up" | "down", steps = 1, dir?: string): Promise<string[]> {
  const all = loadMigrations(dir);
  const applied = await appliedMigrations(db);
  const done: string[] = [];
  if (direction === "up") {
    for (const m of all) {
      if (applied.includes(m.version)) continue;
      await db.exec(`BEGIN;\n${m.up}\nCOMMIT;`);
      await db.query("INSERT INTO schema_migrations (version) VALUES ($1)", [m.version]);
      done.push(m.version);
    }
  } else {
    const toRevert = [...applied].reverse().slice(0, steps);
    for (const version of toRevert) {
      const m = all.find((x) => x.version === version);
      if (!m) throw new Error(`Missing migration file for applied version ${version}`);
      await db.exec(`BEGIN;\n${m.down}\nCOMMIT;`);
      await db.query("DELETE FROM schema_migrations WHERE version = $1", [version]);
      done.push(version);
    }
  }
  return done;
}
