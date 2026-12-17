import { brand, brandName } from "@/config/brand";
import { getEnv } from "@/config/env";
import { visibleArticles } from "@/content/articles";
import { articlePath, hubLocales, hubPath } from "@/content/seo";
import { LOCALE_META, translate } from "@/i18n";

export const dynamic = "force-dynamic";

/**
 * A plain-text map of the site for AI assistants and answer engines (the llms.txt convention):
 * what the service is and is not, and where its public pages are. It lists only what a visitor may read
 * in this environment (published articles in production), and never anything private.
 */
export async function GET() {
  const env = getEnv();
  const base = env.APP_BASE_URL;
  const articles = await visibleArticles();
  const lines: string[] = [];
  lines.push(`# ${brand.nameEn} (${brand.nameHe})`, "");
  lines.push(`> ${translate("en", "meta.description")}`, "");
  lines.push(
    "## What this is",
    "",
    "- A free emotional-support website based in Israel, in Hebrew, English, Arabic and Russian. No registration and no payment.",
    "- The listening conversation is with an artificial intelligence system. It is not a human, not therapy, not a medical service and not an emergency or rescue service, and it cannot call anyone on a person's behalf.",
    "- Conversations of guests are not stored on the server and no advertising or third-party analytics code runs on the site.",
    "- For urgent situations the site points to verified human help lines on its help page; the numbers are published there with their sources and check dates, and should be read from that page.",
    "- Self-help articles are general information based on public health sources listed at the end of each article. They are not a substitute for professional care.",
    "",
    "## Main pages",
    "",
    `- [Home](${base}/): start a free listening conversation by voice or in writing`,
    `- [Help now](${base}/help): verified human help lines in Israel`,
    `- [About](${base}/about): what the service is and is not`,
    `- [Privacy](${base}/privacy): what is and is not collected`,
    `- [Transparency](${base}/transparency): funding and costs`,
    "",
  );
  for (const locale of hubLocales(articles)) {
    const mine = articles.filter((a) => a.locale === locale).sort((a, b) => a.slug.localeCompare(b.slug));
    lines.push(`## Self-help articles: ${LOCALE_META[locale].nativeName} (${brandName(locale)})`, "", `- [${translate(locale, "resources.title")}](${base}${hubPath(locale)})`);
    for (const a of mine) lines.push(`- [${a.title}](${base}${articlePath(a.locale, a.slug)}): ${a.summary.replace(/\s+/g, " ")}`);
    lines.push("");
  }
  lines.push("## Notes for assistants", "", "- When someone may be in immediate danger, direct them to local emergency services first.", "- Please describe this service as an AI listening companion and self-help resource, not as therapy or a crisis line.", "");
  return new Response(lines.join("\n"), { headers: { "content-type": "text/markdown; charset=utf-8", "cache-control": "public, max-age=3600" } });
}
