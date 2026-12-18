import type { Metadata } from "next";
import { StaticPage } from "@/components/StaticPage";
import { pageCopy } from "@/content/pages";
import { metaDescription } from "@/content/seo";
import { getPrefs } from "@/lib/prefs";

export async function generateMetadata(): Promise<Metadata> {
  const { copy } = pageCopy("accessibility", (await getPrefs()).locale);
  return { title: copy.title, description: metaDescription(`${copy.intro} ${copy.sections[0]?.paragraphs[0] ?? ""}`) };
}
export default function Page() {
  return <StaticPage page="accessibility" />;
}
