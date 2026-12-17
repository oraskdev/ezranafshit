import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    environment: "node",
    include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts", "tests/scenarios/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: { APP_ENV: "test" },
    pool: "forks",
  },
});
