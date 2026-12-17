import type { Metadata } from "next";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { MemoryClient } from "@/components/MemoryClient";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await getPrefs()).locale, "memory.title"), robots: { index: false, follow: false } };
}
export default async function MemoryPage() {
  const { locale } = await getPrefs();
  return (
    <main id="main">
      <h1>{translate(locale, "memory.title")}</h1>
      <p>{translate(locale, "memory.lead")}</p>
      <MemoryClient />
    </main>
  );
}
