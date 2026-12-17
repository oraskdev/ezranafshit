import type { Metadata } from "next";
import { getFlags } from "@/config/flags";
import { translate, type MessageKey } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { getPaymentProvider } from "@/payments";
import { DonateClient } from "@/components/DonateClient";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  return { title: translate((await getPrefs()).locale, "donate.title"), robots: { index: false, follow: false } };
}

export default async function DonatePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { locale } = await getPrefs();
  const t = (k: MessageKey) => translate(locale, k);
  const flags = await getFlags();
  const { status } = await searchParams;
  let sandbox = true;
  let usable = flags.payments;
  if (usable) {
    try {
      sandbox = getPaymentProvider().sandbox;
      if (!sandbox && !flags.live_payments) usable = false;
    } catch {
      usable = false;
    }
  }
  return (
    <main id="main">
      <h1>{t("donate.title")}</h1>
      <p>{t("donate.lead")}</p>
      {status === "thanks" ? <div className="notice" role="status" data-testid="donate-thanks">{t("donate.thanks")}</div> : null}
      {status === "canceled" ? <div className="notice" role="status">{t("donate.canceled")}</div> : null}
      {usable ? <DonateClient sandbox={sandbox} /> : <div className="notice" data-testid="donate-disabled">{t("donate.disabled")}</div>}
    </main>
  );
}
