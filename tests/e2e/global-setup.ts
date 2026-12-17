import { mkdirSync, writeFileSync } from "node:fs";
import { createAdmin } from "../../src/admin/auth";
import { setEnvForTests } from "../../src/config/env";
import { createPgDb, migrate, setDbForTests } from "../../src/db";
import { seedReference, seedSynthetic } from "../../scripts/seed";

/** Rebuilds the dedicated e2e database: migrations, reference data, known aggregate totals, two admins. */
export default async function globalSetup() {
  const url = process.env.E2E_DATABASE_URL ?? "postgres://hfy:hfy_local_dev@127.0.0.1:5432/hfy_e2e";
  setEnvForTests({ APP_ENV: "test" });
  const db = await createPgDb(url, { max: 2 });
  setDbForTests(db);
  await db.exec("DROP SCHEMA IF EXISTS finance CASCADE; DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
  await migrate(db, "up");
  await seedReference(db);
  const totals = await seedSynthetic(db, new Date(), false);
  const password = "e2e-admin-password-123";
  const owner = await createAdmin("owner@e2e.test", password, "owner", db);
  const editor = await createAdmin("editor@e2e.test", password, "content_reviewer", db);
  const fresh = await createAdmin("fresh@e2e.test", password, "auditor", db); // never signed in before the setup test
  mkdirSync("test-results", { recursive: true });
  writeFileSync("test-results/.e2e-state.json", JSON.stringify({ password, owner: owner.totpSecret, editor: editor.totpSecret, fresh: fresh.totpSecret, totals }));
  await db.close();
  setDbForTests(undefined);
}
