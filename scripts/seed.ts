import { existsSync, readFileSync } from "node:fs";
import { createPgDb, type Db } from "../src/db";
import { createAdmin } from "../src/admin/auth";
import { CONSENT_VERSIONS } from "../src/consent/accounts";
import { promptFingerprint } from "../src/conversation/prompts";
import { COUNTRY_PACKS } from "../src/countries";
import { sha256 } from "../src/security/crypto";
import { he } from "../src/i18n/catalogs/he";

/** The consent text a person actually sees (Hebrew source), hashed so a later wording change is detectable. */
const CONSENT_TEXT: Record<string, string> = {
  ai_disclosure: `${he["gate.disclosure"]}\n${he["gate.processing"]}\n${he["gate.clickConsent"]}`,
  memory: he["memory.consentBody"],
  contacts: he["contacts.consentBody"],
  location_share: `${he["contacts.locationConsent"]}\n${he["contacts.includeLocation"]}`,
};
import { hourBucket } from "../src/reporting/metrics";

/**
 * Seeds reference rows (consent versions, country policies, prompt version) and, with
 * `--synthetic`, a deterministic set of SIMULATED aggregate events for dashboards and tests.
 * Synthetic rows are always flagged simulated=true and can never be mistaken for real usage.
 */
export async function seedReference(db: Db): Promise<void> {
  for (const [kind, version] of Object.entries(CONSENT_VERSIONS)) {
    await db.query("INSERT INTO consent_versions (kind, version, text_sha256) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING", [kind, version, sha256(CONSENT_TEXT[kind] ?? `${kind}:${version}`)]);
  }
  for (const pack of Object.values(COUNTRY_PACKS)) {
    await db.query("INSERT INTO country_policies (country, status, pack_version, min_age) VALUES ($1,$2,$3,$4) ON CONFLICT (country) DO NOTHING", [pack.code, pack.status === "approved" ? "review_candidate" : pack.status, pack.version, pack.minAge]);
  }
  const fp = promptFingerprint();
  await db.query("INSERT INTO prompt_versions (name, version, sha256, status) VALUES ($1,$2,$3,'draft') ON CONFLICT (name, version) DO NOTHING", [fp.name, fp.version, fp.sha256]);
}

/** Loads the dated price estimates from config/pricing-seed.json for units that have no price version yet. */
export async function seedPrices(db: Db): Promise<number> {
  const file = "config/pricing-seed.json";
  if (!existsSync(file)) return 0;
  const seed = JSON.parse(readFileSync(file, "utf8")) as { source: string; checkedOn: string; prices: { provider: string; unit: string; usdPerMillion: number; source?: string }[] };
  let added = 0;
  for (const p of seed.prices) {
    const existing = await db.query("SELECT 1 FROM pricing_versions WHERE provider = $1 AND unit = $2 LIMIT 1", [p.provider, p.unit]);
    if (existing.rows.length > 0) continue;
    await db.query("INSERT INTO pricing_versions (provider, unit, price_micro_usd, per_units, effective_from, source_url, status, created_by) VALUES ($1,$2,$3,1000000,$4::date,$5,'estimate','pricing-seed')", [p.provider, p.unit, Math.round(p.usdPerMillion * 1_000_000), seed.checkedOn, p.source ?? seed.source]);
    added++;
  }
  return added;
}

/**
 * First owner account for hosts without a shell (free hosting plans). Runs only while the admin table is
 * empty and both ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD are set in the service environment.
 * The authenticator key is shown in the browser at the first sign-in. Remove both variables afterwards.
 */
export async function bootstrapOwner(db: Db, env: Record<string, string | undefined> = process.env): Promise<string> {
  const email = env.ADMIN_BOOTSTRAP_EMAIL;
  const password = env.ADMIN_BOOTSTRAP_PASSWORD;
  if (!email || !password) return "owner bootstrap: not requested";
  const existing = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM admin_users");
  if ((existing.rows[0]?.n ?? 0) > 0) return "owner bootstrap: skipped, an admin already exists (remove ADMIN_BOOTSTRAP_* from the environment)";
  await createAdmin(email, password, "owner", db);
  return "owner bootstrap: owner account created; the authenticator key is shown at first sign-in";
}

export interface SyntheticTotals {
  [metric: string]: number;
}

/** Deterministic synthetic aggregates: known totals so dashboard tests can assert exact numbers. */
export async function seedSynthetic(db: Db, now = new Date(), simulated = true): Promise<SyntheticTotals> {
  const totals: SyntheticTotals = {};
  const add = async (metric: string, value: number, hoursAgo: number, country: string, language: string, channel: "text" | "voice" | "none") => {
    const at = new Date(now.getTime() - hoursAgo * 3_600_000);
    await db.query(
      `INSERT INTO usage_buckets (bucket_start, country, language, channel, metric, simulated, value) VALUES ($1,$2,$3,$4,$5,$6,$7)
       ON CONFLICT (bucket_start, country, language, channel, metric, simulated) DO UPDATE SET value = usage_buckets.value + EXCLUDED.value`,
      [hourBucket(at), country, language, channel, metric, simulated, value],
    );
    totals[metric] = (totals[metric] ?? 0) + value;
  };
  for (let day = 0; day < 6; day++) {
    const h = day * 24 + 2;
    await add("session_started", 40 + day * 5, h, "IL", "he", "text");
    await add("session_started", 20 + day * 2, h, "IL", "he", "voice");
    await add("session_started", 10, h, "IL", "ar", "text");
    await add("session_started", 3, h, "IL", "ru", "text"); // small cell: must be suppressed in breakdowns
    await add("session_ended", 30 + day * 4, h, "IL", "he", "text");
    await add("session_seconds", (30 + day * 4) * 600, h, "IL", "he", "text");
    await add("turn", 300 + day * 10, h, "IL", "he", "text");
    await add("voice_turn", 120, h, "IL", "he", "voice");
    await add("safety_state_2", 12, h, "IL", "he", "text");
    await add("safety_state_3", 2, h, "IL", "he", "text");
    await add("help_click", 9, h, "IL", "he", "none");
  }
  for (const [le, count] of [[300, 40], [500, 80], [800, 60], [1200, 30], [2000, 12], [5000, 3]] as const) {
    await db.query("INSERT INTO latency_histograms (bucket_start, metric, le_ms, simulated, count) VALUES ($1,'text_first_token',$2,$3,$4) ON CONFLICT (bucket_start, metric, le_ms, simulated) DO UPDATE SET count = latency_histograms.count + EXCLUDED.count", [hourBucket(new Date(now.getTime() - 3_600_000)), le, simulated, count]);
  }
  return totals;
}

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const db = await createPgDb(url, { max: 1 });
  try {
    await seedReference(db);
    console.log("reference data seeded");
    console.log(`price estimates added: ${await seedPrices(db)}`);
    console.log(await bootstrapOwner(db));
    if (process.argv.includes("--synthetic")) {
      if (process.env.APP_ENV === "production") throw new Error("synthetic data is refused in production");
      const totals = await seedSynthetic(db);
      console.log("synthetic SIMULATED aggregates seeded:", JSON.stringify(totals));
    }
  } finally {
    await db.close();
  }
}
if (process.argv[1]?.endsWith("seed.ts")) {
  main().catch((e) => {
    console.error(e instanceof Error ? e.message : e);
    process.exit(1);
  });
}
