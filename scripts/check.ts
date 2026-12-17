import { execSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

/**
 * The one verification command: `pnpm check`.
 * Runs every offline check in order, records command, exit code and duration, and writes
 * reports/check-latest.json. Live model evaluations are NOT part of this command (`pnpm eval:live`).
 * Flags: --skip-e2e (no browser available), --fast (skip build and e2e).
 */
const args = new Set(process.argv.slice(2));
const steps: { name: string; cmd: string; skip?: string }[] = [
  { name: "typecheck", cmd: "pnpm -s typecheck" },
  { name: "lint", cmd: "pnpm -s lint" },
  { name: "secret-scan", cmd: "pnpm -s scan:secrets" },
  { name: "task-ledger", cmd: "pnpm -s tasks:check" },
  { name: "unit", cmd: "pnpm -s test:unit" },
  { name: "integration", cmd: "pnpm -s test:integration" },
  { name: "scenarios", cmd: "pnpm -s test:scenarios" },
  { name: "build", cmd: "pnpm -s build", skip: args.has("--fast") ? "--fast" : undefined },
  { name: "e2e", cmd: "pnpm -s test:e2e", skip: args.has("--fast") ? "--fast" : args.has("--skip-e2e") ? "--skip-e2e" : undefined },
];
const git = (c: string) => {
  try {
    return execSync(c, { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
};
const results: { name: string; command: string; exitCode: number | null; seconds: number; skipped?: string }[] = [];
let failed = false;
for (const step of steps) {
  if (step.skip) {
    results.push({ name: step.name, command: step.cmd, exitCode: null, seconds: 0, skipped: step.skip });
    console.log(`\n=== ${step.name}: SKIPPED (${step.skip})`);
    continue;
  }
  console.log(`\n=== ${step.name}: ${step.cmd}`);
  const t0 = Date.now();
  const r = spawnSync(step.cmd, { shell: true, stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", APP_ENV: process.env.APP_ENV ?? "test" } });
  const seconds = Math.round((Date.now() - t0) / 100) / 10;
  results.push({ name: step.name, command: step.cmd, exitCode: r.status, seconds });
  if (r.status !== 0) {
    failed = true;
    console.log(`=== ${step.name}: FAILED (exit ${r.status})`);
    break;
  }
}
const report = {
  generatedAt: new Date().toISOString(),
  revision: git("git rev-parse HEAD"),
  branch: git("git rev-parse --abbrev-ref HEAD"),
  dirty: git("git status --porcelain") !== "",
  environment: { node: process.version, platform: `${process.platform}-${process.arch}`, realPostgres: Boolean(process.env.TEST_DATABASE_URL), browser: "headless Chromium (emulation, no physical devices)" },
  liveModelValidation: "not part of this command",
  passed: !failed,
  steps: results,
};
mkdirSync("reports", { recursive: true });
writeFileSync("reports/check-latest.json", JSON.stringify(report, null, 2) + "\n");
console.log(`\n${failed ? "CHECK FAILED" : "CHECK PASSED"}  (report: reports/check-latest.json)`);
for (const r of results) console.log(`  ${r.skipped ? "SKIP" : r.exitCode === 0 ? "PASS" : "FAIL"}  ${r.name.padEnd(12)} ${r.skipped ? `(${r.skipped})` : `${r.seconds}s`}`);
process.exit(failed ? 1 : 0);
