import type { Metadata } from "next";
import { DEFAULT_MESSAGE } from "@/contacts";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { ContactsClient } from "@/components/ContactsClient";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await getPrefs()).locale, "contacts.title"), robots: { index: false, follow: false } };
}
export default async function ContactsPage() {
  const { locale } = await getPrefs();
  return (
    <main id="main">
      <h1>{translate(locale, "contacts.title")}</h1>
      <p>{translate(locale, "contacts.lead")}</p>
      <ContactsClient defaultMessage={DEFAULT_MESSAGE[locale] ?? DEFAULT_MESSAGE.en!} />
    </main>
  );
}
