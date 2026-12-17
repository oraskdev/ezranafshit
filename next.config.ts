import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  output: "standalone",
  serverExternalPackages: ["pg", "ioredis", "@electric-sql/pglite"],
  outputFileTracingIncludes: { "/*": ["./migrations/**/*", "./content/**/*"] },
  devIndicators: false,
};

export default config;
