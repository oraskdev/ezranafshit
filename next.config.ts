import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  output: process.env.BUILD_STANDALONE === "1" ? "standalone" : undefined,
  serverExternalPackages: ["pg", "ioredis", "@electric-sql/pglite"],
  outputFileTracingIncludes: { "/*": ["./migrations/**/*", "./content/**/*"] },
  devIndicators: false,
};

export default config;
