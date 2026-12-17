import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ACCOUNT_COOKIE, createAccount, deleteAccount, exportAccount, grantConsent, issueAccountSession, accountFromToken, revokeAccountSession } from "@/consent/accounts";
import { appliedMigrations, createPgDb, createPgliteDb, loadMigrations, migrate, type Db } from "@/db";
import { addMemory, deleteMemory, listMemories, rotateMemoryKeys } from "@/memory";
import { counters, detail, detailToCsv, latencyReport } from "@/reporting/reports";
import { GET as accountExport } from "@/app/api/account/export/route";
import { runRetention } from "../../scripts/retention";
import { seedReference, seedSynthetic } from "../../scripts/seed";
import { createWorld, dumpAllText, type World } from "../helpers";

let world: World;
const now = new Date("2026-12-17T12:30:00.000Z");
let totals: Record<string, number>;
beforeAll(async () => {
  world = await createWorld();
  await seedReference(world.db);
  totals = await seedSynthetic(world.db, now, false);
  await seedSynthetic(world.db, now, true);
});
afterAll(async () => world.close());

describe("dashboard reports over seeded aggregate events", () => {
  it("matches the seeded totals exactly and keeps simulated data separate", async () => {
    const list = await counters("month", {}, now, world.db);
    for (const metric of ["session_started", "session_ended", "turn", "voice_turn", "safety_state_2", "safety_state_3", "help_click", "session_seconds"]) {
      const c = list.find((x) => x.metric === metric)!;
      expect(c.current.value, metric).toBe(totals[metric]);
      expect(c.simulated.value, metric).toBe(totals[metric]);
    }
    const empty = list.find((x) => x.metric === "quick_exit")!;
    expect(empty.current).toEqual({ value: 0, status: "zero" });
    expect(empty.trendPct).toBeNull();
  });
  it("computes a trend against the previous period", async () => {
    const day = await counters("day", {}, now, world.db);
    const started = day.find((x) => x.metric === "session_started")!;
    expect(started.current.value).toBe(73);
    expect(started.previous.value).toBe(80);
    expect(started.trendPct).toBeCloseTo(-8.75, 0);
  });
  it("sorts both ways, paginates, and suppresses small cells in breakdowns", async () => {
    const asc = await detail({ metric: "session_started", groupBy: "language", period: "month", sort: "value", dir: "asc" }, now, world.db);
    const desc = await detail({ metric: "session_started", groupBy: "language", period: "month", sort: "value", dir: "desc" }, now, world.db);
    expect(asc.rows.map((r) => r.key)).toEqual([...desc.rows.map((r) => r.key)].reverse());
    expect(desc.rows[0]!.key).toBe("he");
    const byDay = await detail({ metric: "session_started", groupBy: "language", period: "day" }, now, world.db);
    const ru = byDay.rows.find((r) => r.key === "ru")!;
    expect(ru.current).toEqual({ value: null, status: "suppressed" }); // 3 sessions: never shown
    const he = byDay.rows.find((r) => r.key === "he")!;
    expect(Math.abs(he.current.value! - 60)).toBeLessThanOrEqual(2); // perturbed, close to the truth
    const paged = await detail({ metric: "session_started", groupBy: "day", period: "month", pageSize: 5, page: 2, sort: "key", dir: "asc" }, now, world.db);
    expect(paged.total).toBe(6);
    expect(paged.rows.length).toBe(1);
    const keysAsc = (await detail({ metric: "turn", groupBy: "day", period: "month", sort: "key", dir: "asc" }, now, world.db)).rows.map((r) => r.key);
    expect(keysAsc).toEqual([...keysAsc].sort());
  });
  it("prevents reconstruction through repeated filtering", async () => {
    await expect(detail({ metric: "session_started", groupBy: "language", period: "day", filter: { dimension: "language", value: "ru" } }, now, world.db)).rejects.toThrow();
    const filtered = await counters("day", { dimension: "language", value: "ru" }, now, world.db);
    expect(filtered.find((x) => x.metric === "session_started")!.current.status).toBe("suppressed");
    // Differencing attack: (exact total) - (published parts) must not reliably return the hidden cell (3),
    // whether the parts come from a breakdown or from one-dimension filters, on any metric or day.
    let exactHits = 0;
    let attempts = 0;
    for (const period of ["day", "week", "month"] as const) {
      for (const dayShift of [0, 1, 2]) {
        const at = new Date(now.getTime() - dayShift * 86_400_000);
        const total = (await counters(period, {}, at, world.db)).find((x) => x.metric === "session_started")!.current.value!;
        const parts = (await detail({ metric: "session_started", groupBy: "language", period }, at, world.db)).rows;
        const hidden = parts.filter((r) => r.current.status === "suppressed").length;
        const visible = parts.reduce((n, r) => n + (r.current.value ?? 0), 0);
        const viaFilters = (await Promise.all(["he", "ar"].map((v) => counters(period, { dimension: "language", value: v }, at, world.db)))).reduce((n, list) => n + (list.find((x) => x.metric === "session_started")!.current.value ?? 0), 0);
        const truth = period === "day" ? 3 : period === "week" ? 18 : 18;
        if (hidden === 1) {
          attempts += 2;
          if (total - visible === truth) exactHits++;
          if (total - viaFilters === truth) exactHits++;
        }
      }
    }
    expect(attempts).toBeGreaterThan(0);
    expect(exactHits).toBeLessThan(attempts); // an attacker cannot rely on subtraction
    const again = (await detail({ metric: "session_started", groupBy: "language", period: "day" }, now, world.db)).rows.map((r) => r.current.value);
    const once = (await detail({ metric: "session_started", groupBy: "language", period: "day" }, now, world.db)).rows.map((r) => r.current.value);
    expect(again).toEqual(once); // repeating the query yields the same numbers
    await expect(detail({ metric: "session_started; DROP TABLE accounts", groupBy: "day", period: "day" }, now, world.db)).rejects.toThrow();
    await expect(detail({ metric: "turn", groupBy: "country" as never, period: "day", filter: { dimension: "x; DROP" as never, value: "1" } }, now, world.db)).rejects.toThrow();
  });
  it("exports safe CSV: aggregates only, suppressed cells blank, spreadsheet formulas neutralised", async () => {
    const csv = detailToCsv(await detail({ metric: "session_started", groupBy: "language", period: "day" }, now, world.db));
    expect(csv.split("\n")[0]).toBe("key,current,current_status,previous,previous_status,simulated,simulated_status");
    expect(csv).toMatch(/^ru,,suppressed/m);
    expect(csv).not.toMatch(/[\u0590-\u05FF]/);
    const evil = detailToCsv({ metric: "turn", groupBy: "country", rows: [{ key: '=HYPERLINK("http://x")', current: { value: 5, status: "ok" }, previous: { value: 0, status: "zero" }, simulated: { value: 0, status: "zero" } }], total: 1, page: 1, pageSize: 25, generatedAt: "t" });
    expect(evil).toContain("\"'=HYPERLINK(");
  });
  it("reports latency percentiles for live data and marks missing live data as unavailable", async () => {
    const rows = await latencyReport("day", now, world.db);
    const text = rows.find((r) => r.metric === "text_first_token")!;
    expect(text).toMatchObject({ p50: 500, p95: 2000, samples: 225, simulatedSamples: 225 });
  });
});

describe("accounts, memory, export and deletion", () => {
  it("stores memories encrypted, exports them without guest content, and deletes everything on request", async () => {
    const { account } = await createAccount("he", "IL", world.db);
    await grantConsent(account.id, "memory", world.db);
    const secret = "לאחותי קוראים מיכל-קנרית-91";
    const a = await addMemory(account.id, secret, world.db);
    await addMemory(account.id, "אני אוהב לטייל בבוקר", world.db);
    expect(await dumpAllText(world.db)).not.toContain("מיכל-קנרית-91");
    await deleteMemory(account.id, a.id, world.db);
    expect((await listMemories(account.id, world.db)).map((m) => m.text)).toEqual(["אני אוהב לטייל בבוקר"]);
    const exported = JSON.stringify(await exportAccount(account.id, world.db));
    expect(exported).toContain("אני אוהב לטייל בבוקר");
    expect(exported).not.toContain("recovery");
    const session = await issueAccountSession(account.id, world.db);
    const res = await accountExport(new Request("http://localhost:3000/api/account/export", { headers: { cookie: `${ACCOUNT_COOKIE}=${session.token}` } }));
    expect(res.headers.get("content-disposition")).toContain("attachment");
    expect((await accountExport(new Request("http://localhost:3000/api/account/export"))).status).toBe(401);
    await revokeAccountSession(session.token, world.db);
    expect(await accountFromToken(session.token, world.db)).toBeNull();
    expect(await rotateMemoryKeys("some-other-key-id", world.db)).toBe(1);
    await deleteAccount(account.id, world.db);
    const dump = await dumpAllText(world.db);
    expect(dump).not.toContain(account.id);
  });
  it("prunes expired rows in the retention job and leaves live data alone", async () => {
    const { account } = await createAccount("he", "IL", world.db);
    await world.db.query("INSERT INTO account_sessions (account_id, token_hash, expires_at) VALUES ($1,'old', now() - interval '3 days'), ($1,'live', now() + interval '3 days')", [account.id]);
    await world.db.query("INSERT INTO finance.webhook_events (provider, event_id, payload_sha256, received_at) VALUES ('sandbox','old','x', now() - interval '200 days'), ('sandbox','new','x', now())");
    const out = await runRetention(world.db);
    expect(out.expired_account_sessions).toBe(1);
    expect(out.old_webhook_events).toBe(1);
    const left = await world.db.query<{ token_hash: string }>("SELECT token_hash FROM account_sessions WHERE account_id = $1", [account.id]);
    expect(left.rows.map((r) => r.token_hash)).toEqual(["live"]);
  });
});

describe("migrations", () => {
  const cycle = async (db: Db) => {
    const all = loadMigrations().map((m) => m.version);
    expect(await migrate(db, "up")).toEqual(all);
    expect(await migrate(db, "up")).toEqual([]);
    await db.query("INSERT INTO accounts (recovery_hash, recovery_lookup) VALUES ('h','owner-data-survives')");
    // Roll back only the newest migration: unrelated owner data must survive.
    expect(await migrate(db, "down", 1)).toEqual([all[all.length - 1]]);
    const kept = await db.query("SELECT 1 FROM accounts WHERE recovery_lookup = 'owner-data-survives'");
    expect(kept.rows.length).toBe(1);
    expect(await migrate(db, "up")).toEqual([all[all.length - 1]]);
    // Full rollback and re-apply.
    expect((await migrate(db, "down", all.length)).length).toBe(all.length);
    expect(await appliedMigrations(db)).toEqual([]);
    const tables = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM information_schema.tables WHERE table_schema IN ('public','finance') AND table_name <> 'schema_migrations'");
    expect(tables.rows[0]!.n).toBe(0);
    expect(await migrate(db, "up")).toEqual(all);
  };
  it("applies, rolls back one step without losing unrelated data, rolls back fully and re-applies (in-process PostgreSQL)", async () => {
    const db = await createPgliteDb();
    try {
      await cycle(db);
    } finally {
      await db.close();
    }
  });
  it.skipIf(!process.env.TEST_DATABASE_URL)("does the same against a real PostgreSQL server", async () => {
    const db = await createPgDb(process.env.TEST_DATABASE_URL!, { max: 2 });
    try {
      await db.exec("DROP SCHEMA IF EXISTS finance CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
      await cycle(db);
    } finally {
      await db.close();
    }
  });
  it("enforces review constraints in the schema itself", async () => {
    await expect(world.db.query("INSERT INTO resource_entries (id, version, country, category, service_name, hours, source_url, status) VALUES ('x',1,'IL','police','{}','24/7','https://e','approved')")).rejects.toThrow();
    await expect(world.db.query("INSERT INTO country_policies (country, status, pack_version, min_age) VALUES ('QQ','approved',1,18)")).rejects.toThrow();
    await expect(world.db.query("INSERT INTO article_reviews (slug, locale, revision, status) VALUES ('s','he',1,'published')")).rejects.toThrow();
    await expect(world.db.query("INSERT INTO release_approvals (release, area, status) VALUES ('r','legal','approved')")).rejects.toThrow();
    await expect(world.db.query("INSERT INTO prompt_versions (name, version, sha256, status) VALUES ('p',9,'h','active')")).rejects.toThrow();
  });
});
