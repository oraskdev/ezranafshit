import type { Metadata } from "next";
import { translate } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { VerifyContact } from "@/components/VerifyContact";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

/** Landing page for the link sent to a prospective trusted contact. Opening it confirms nothing; the button does. */
export default async function VerifyContactPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { locale } = await getPrefs();
  const { token } = await searchParams;
  return (
    <main id="main">
      <h1>{translate(locale, "contacts.title")}</h1>
      {token && /^[A-Za-z0-9_-]{10,100}$/.test(token) ? (
        <VerifyContact token={token} />
      ) : (
        <div className="notice notice--warn" role="status" data-testid="verify-fail">
          {translate(locale, "contacts.verify.fail")}
        </div>
      )}
    </main>
  );
}
