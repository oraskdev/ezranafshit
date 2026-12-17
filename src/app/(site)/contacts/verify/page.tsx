import type { Metadata } from "next";
import { verifyContact } from "@/contacts";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Landing page for the link sent to a prospective trusted contact. Opening it is the contact's own confirmation. */
export default async function VerifyContactPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { locale } = await getPrefs();
  const { token } = await searchParams;
  let ok = false;
  try {
    ok = token ? await verifyContact(token) : false;
  } catch {
    ok = false;
  }
  return (
    <main id="main">
      <h1>{translate(locale, "contacts.title")}</h1>
      <div className={`notice ${ok ? "" : "notice--warn"}`} role="status" data-testid={ok ? "verify-ok" : "verify-fail"}>
        {translate(locale, ok ? "contacts.verify.ok" : "contacts.verify.fail")}
      </div>
    </main>
  );
}
