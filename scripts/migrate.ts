import { createPgDb, migrate, appliedMigrations } from "../src/db";

/** Usage: tsx scripts/migrate.ts up | down [steps] | status */
async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is required");
  const [direction = "up", stepsArg] = process.argv.slice(2);
  const db = await createPgDb(url, { max: 1 });
  try {
    if (direction === "status") {
      console.log("applied:", (await appliedMigrations(db)).join(", ") || "(none)");
    } else if (direction === "up" || direction === "down") {
      const done = await migrate(db, direction, stepsArg ? Number(stepsArg) : 1);
      console.log(`${direction}: ${done.length ? done.join(", ") : "nothing to do"}`);
    } else {
      throw new Error(`unknown direction "${direction}"`);
    }
  } finally {
    await db.close();
  }
}
main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
