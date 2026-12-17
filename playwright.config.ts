import { defineConfig } from "@playwright/test";

const DB = process.env.E2E_DATABASE_URL ?? "postgres://hfy:hfy_local_dev@127.0.0.1:5432/hfy_e2e";
const common = {
  NEXT_TELEMETRY_DISABLED: "1",
  APP_ENV: "test",
  DATABASE_URL: DB,
  FLAG_MESSAGING: "true",
  FLAG_PAYMENTS: "true",
  PAYMENT_WEBHOOK_SECRET: "e2e-webhook-secret-0123456789",
  SAFETY_EVAL_PROVIDER: "fake",
  LOG_LEVEL: "info",
};

/**
 * End-to-end tests run against a production build with fake providers and a dedicated database.
 * Everything is emulation in headless Chromium: no physical devices, no real calls, messages or charges.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"], ["json", { outputFile: "test-results/e2e-results.json" }]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: "http://localhost:3200",
    locale: "he-IL",
    trace: "off",
    launchOptions: { args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] },
  },
  webServer: [
    { command: "npx next start -p 3200", url: "http://localhost:3200/api/health", reuseExistingServer: false, timeout: 60_000, env: { ...common, APP_BASE_URL: "http://localhost:3200" }, stdout: "pipe", stderr: "pipe" },
    { command: "npx next start -p 3201", url: "http://localhost:3201/api/health", reuseExistingServer: false, timeout: 60_000, env: { ...common, APP_BASE_URL: "http://localhost:3201", STAGING_BASIC_AUTH: "reviewer:correct-horse-battery-staple" }, stdout: "pipe", stderr: "pipe" },
  ],
});
