import type { MetadataRoute } from "next";
import { getEnv } from "@/config/env";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const env = getEnv();
  if (!(env.ALLOW_INDEXING && env.APP_ENV === "production")) return { rules: [{ userAgent: "*", disallow: "/" }] };
  return {
    rules: [{ userAgent: "*", allow: ["/", "/help", "/about", "/privacy", "/accessibility", "/resources", "/transparency"], disallow: ["/api/", "/chat", "/talk", "/memory", "/contacts", "/settings", "/admin", "/donate", "/exit", "/offline"] }],
    sitemap: `${env.APP_BASE_URL}/sitemap.xml`,
  };
}
