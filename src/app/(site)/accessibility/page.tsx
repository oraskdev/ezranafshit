import type { Metadata } from "next";
import { StaticPage } from "@/components/StaticPage";
import { pageCopy } from "@/content/pages";
import { getPrefs } from "@/lib/prefs";

export async function generateMetadata(): Promise<Metadata> {
  return { title: pageCopy("accessibility", (await getPrefs()).locale).copy.title };
}
export default function Page() {
  return <StaticPage page="accessibility" />;
}
