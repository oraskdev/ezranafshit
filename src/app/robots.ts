import type { MetadataRoute } from "next";
import { getEnv } from "@/config/env";
import { indexingAllowed } from "@/content/seo";

export const dynamic = "force-dynamic";

export default function robots(): MetadataRoute.Robots {
  const env = getEnv();
  if (!indexingAllowed()) return { rules: [{ userAgent: "*", disallow: "/" }] };
  const allow = ["/", "/help", "/why-ai", "/about", "/privacy", "/accessibility", "/resources", "/transparency", "/llms.txt"];
  const disallow = ["/api/", "/chat", "/talk", "/memory", "/contacts", "/settings", "/admin", "/donate", "/exit", "/offline"];
  // Search engines and the crawlers that AI assistants use to find and cite pages are welcome on the public
  // pages; private screens are closed to everyone.
  const assistants = ["OAI-SearchBot", "ChatGPT-User", "GPTBot", "PerplexityBot", "Perplexity-User", "ClaudeBot", "Claude-SearchBot", "Claude-User", "Google-Extended", "Applebot-Extended", "Bingbot", "Googlebot"];
  return {
    rules: [
      { userAgent: "*", allow, disallow },
      { userAgent: assistants, allow, disallow },
    ],
    sitemap: `${env.APP_BASE_URL}/sitemap.xml`,
  };
}
