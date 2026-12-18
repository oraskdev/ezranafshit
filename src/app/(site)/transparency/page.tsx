import { metaDescription } from "@/content/seo";
import type { Metadata } from "next";
import { translate, type MessageKey } from "@/i18n";
import { getPrefs } from "@/lib/prefs";
import { fundedMinutes, fundingSummary } from "@/payments";
import { counters, spendReport } from "@/reporting/reports";

export const dynamic = "force-dynamic";
export async function generateMetadata(): Promise<Metadata> {
  const { locale } = await getPrefs();
  return { title: translate(locale, "transparency.title"), description: metaDescription(`${translate(locale, "home.funding.line1")} ${translate(locale, "transparency.lead")}`) };
}

/** Public aggregate transparency. Unavailable figures are shown as unavailable, never estimated. */
export default async function TransparencyPage() {
  const { locale } = await getPrefs();
  const t = (k: MessageKey) => translate(locale, k);
  const na = t("transparency.unavailable");
  let sessions: string = na;
  let minutes: string = na;
  let simulatedOnly = false;
  let funding: Awaited<ReturnType<typeof fundingSummary>> | null = null;
  let funded: number | null = null;
  try {
    const c = await counters("month");
    const started = c.find((x) => x.metric === "session_started");
    const seconds = c.find((x) => x.metric === "session_seconds");
    if (started) {
      sessions = String(started.current.value ?? 0);
      simulatedOnly = (started.current.value ?? 0) === 0 && (started.simulated.value ?? 0) > 0;
    }
    if (seconds) minutes = String(Math.round((seconds.current.value ?? 0) / 60));
    funding = await fundingSummary("ILS", false);
    const spend = await spendReport();
    // Funded minutes need a measured cost per minute and funds held in the same currency as the cost (USD).
    // Funds in other currencies are not converted: no exchange rate is assumed.
    const usd = await fundingSummary("USD", false);
    funded = usd.availableMinor > 0 ? fundedMinutes(usd.availableMinor * 10_000, spend.costPerMinuteMicroUsd) : null;
  } catch {
    funding = null;
  }
  const money = (minor: number) => new Intl.NumberFormat(locale, { style: "currency", currency: "ILS", maximumFractionDigits: 0 }).format(minor / 100);
  return (
    <main id="main">
      <h1>{t("transparency.title")}</h1>
      <p>{t("transparency.lead")}</p>
      {simulatedOnly ? <div className="notice">{t("transparency.simulatedOnly")}</div> : null}
      <div className="kpis">
        <div className="kpi">
          <b className="num">{sessions}</b>
          <small>{t("transparency.sessions")}</small>
        </div>
        <div className="kpi">
          <b className="num">{minutes}</b>
          <small>{t("transparency.minutes")}</small>
        </div>
      </div>
      <h2>{t("transparency.funding")}</h2>
      <div className="kpis">
        <div className="kpi">
          <b className="num">{funding ? money(funding.netReceivedMinor) : na}</b>
          <small>{t("transparency.received")}</small>
        </div>
        <div className="kpi">
          <b className="num">{funding ? money(funding.pledgedMinor) : na}</b>
          <small>{t("transparency.pledged")}</small>
        </div>
        <div className="kpi">
          <b className="num">{funding ? money(funding.consumedMinor) : na}</b>
          <small>{t("transparency.consumed")}</small>
        </div>
        <div className="kpi">
          <b className="num">{funded === null ? na : funded}</b>
          <small>{t("transparency.fundedMinutes")}</small>
        </div>
      </div>
      <p className="muted">{t("transparency.limits")}</p>
      <p>
        <a href="/donate">{t("nav.donate")}</a>
      </p>
    </main>
  );
}
