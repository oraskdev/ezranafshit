import type { Metadata } from "next";
import { can } from "@/admin/auth";
import { requireAdminPage } from "@/admin/guard";
import { getDb } from "@/db";
import { fundedMinutes, fundingSummary } from "@/payments";
import { budgetStatus, monthStart } from "@/reporting/budget";
import { spendReport } from "@/reporting/reports";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Calculator } from "@/components/admin/Calculator";
import { Empty, Section, StatusPill } from "@/components/admin/ui";
import { BUDGET_LEVEL_HE, COST_STATUS, GRANT_STAGE, SPONSOR_STATUS, statusOf } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "כספים ותקציב", robots: { index: false, follow: false } };
const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const CUR = [{ value: "ILS", label: "ILS" }, { value: "USD", label: "USD" }, { value: "EUR", label: "EUR" }];

export default async function FinancePage() {
  const { identity, forbidden } = await requireAdminPage("view_finance");
  if (forbidden) return <AdminShell identity={identity} title="כספים ותקציב" forbidden>{null}</AdminShell>;
  const db = await getDb();
  const [budget, spend, ils, ilsAll, prices, grants, sponsors, alerts, recon] = await Promise.all([
    budgetStatus(db),
    spendReport(),
    fundingSummary("ILS", false),
    fundingSummary("ILS", true),
    db.query<{ provider: string; unit: string; price_micro_usd: number; per_units: number; effective_from: string; effective_to: string | null; status: string; source_url: string | null }>("SELECT provider, unit, price_micro_usd, per_units, effective_from, effective_to, status, source_url FROM pricing_versions ORDER BY provider, unit, effective_from DESC"),
    db.query<{ funder: string; program: string; stage: string; amount_minor: number; currency: string; deadline: string | null }>("SELECT funder, program, stage, amount_minor, currency, deadline FROM finance.grants ORDER BY created_at DESC LIMIT 50"),
    db.query<{ sponsor_name: string; amount_minor: number; currency: string; minutes_pledged: number; status: string }>("SELECT sponsor_name, amount_minor, currency, minutes_pledged, status FROM finance.sponsorships ORDER BY created_at DESC LIMIT 50"),
    db.query<{ threshold_pct: number; fired_at: string }>("SELECT threshold_pct, fired_at FROM budget_alerts WHERE period_month = $1::date ORDER BY threshold_pct", [monthStart()]),
    db.query<{ provider: string; period_month: string; invoiced_micro_usd: number; metered_micro_usd: number }>("SELECT provider, period_month, invoiced_micro_usd, metered_micro_usd FROM invoice_reconciliations ORDER BY period_month DESC LIMIT 12"),
  ]);
  const usdFunds = await fundingSummary("USD", false);
  const fundedUsd = usdFunds.availableMinor > 0 ? fundedMinutes(usdFunds.availableMinor * 10_000, spend.costPerMinuteMicroUsd) : null;
  const manage = can(identity.role, "manage_finance");
  const manageBudget = can(identity.role, "manage_budget");
  const today = new Date().toISOString().slice(0, 10);
  const d = (v: string | Date | null) => (v ? new Date(v).toISOString().slice(0, 10) : "");
  return (
    <AdminShell identity={identity} title="כספים ותקציב" lead="כמה מותר להוציא החודש, כמה כבר הוצא, ומאיפה מגיע הכסף. רשומות כספיות נשמרות בנפרד ואינן מקושרות למשתמשים, לשיחות או לנתוני שימוש.">
      <Section title="תקציב החודש" hint="התקרה היא הסכום המרבי שהמערכת רשאית להוציא על ספקי הבינה המלאכותית בחודש הזה. כשהיא מתמלאת, שיחות חדשות נעצרות.">
      <div className="kpis">
        <div className="kpi"><b className="num" data-testid="budget-cap">{usd(budget.capMicroUsd)}</b><small>תקרה מאושרת</small></div>
        <div className="kpi"><b className="num">{usd(budget.spentMicroUsd)}</b><small>נוצל ({budget.pct.toFixed(0)}%)</small></div>
        <div className="kpi"><b className="num">{usd(budget.reserveMicroUsd)}</b><small>רזרבת רציפות לשיחות בסיכון</small></div>
        <div className="kpi"><b style={{ fontSize: "1rem" }}><StatusPill status={statusOf(BUDGET_LEVEL_HE, budget.level)} testId="budget-level" /></b><small>מצב קבלת שיחות · התראות שנשלחו: {alerts.rows.map((a) => `${a.threshold_pct}%`).join(", ") || "אין"}</small></div>
      </div>
      {manageBudget ? (
        <ActionForm action="budget.set" submit="עדכון תקרה" fields={[{ name: "month", label: "חודש", type: "date", value: monthStart() }, { name: "capUsd", label: "תקרה חודשית בדולר (0 = אין הוצאה בתשלום)", type: "number", value: budget.capMicroUsd / 1_000_000 }]} />
      ) : null}
      </Section>
      <Section title="שימוש ועלות לפי ספק (החודש)" hint="כמה נצרך מכל ספק וכמה זה עלה לפי המחירון. ״אומדן״ פירושו חישוב שלנו; ״הותאם לחשבונית״ פירושו שהסכום אומת מול חשבונית הספק.">
      {spend.byProvider.length === 0 ? <Empty>אין שימוש בתשלום החודש.{spend.simulatedQuantity > 0 ? " קיים שימוש מדומה בלבד." : ""}</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">ספק</th><th scope="col">יחידה</th><th scope="col">כמות</th><th scope="col">עלות</th><th scope="col">סטטוס</th></tr></thead>
          <tbody>{spend.byProvider.map((r) => (<tr key={`${r.provider}-${r.unit}`}><th scope="row" className="num">{r.provider}</th><td className="num">{r.unit}</td><td className="num">{r.quantity}</td><td className="num">{r.priced ? usd(r.costMicroUsd) : "ללא מחיר"}</td><td><StatusPill status={statusOf(COST_STATUS, r.status)} /></td></tr>))}</tbody>
        </table></div>
      )}
      </Section>
      <Section title="מחירון הספקים" hint="המחירים שלפיהם מחושבת העלות. הם אינם קבועים בתוכנה: מזינים אותם מדף המחירים הרשמי של הספק, עם קישור למקור ותאריך תחילת תוקף.">
      {prices.rows.length === 0 ? <Empty testId="no-prices">לא הוזן מחירון. שימוש בספקים בתשלום יסומן ״ללא מחיר״.</Empty> : (
        <div className="table-wrap"><table>
          <thead><tr><th scope="col">ספק</th><th scope="col">יחידה</th><th scope="col">מחיר</th><th scope="col">בתוקף מ-</th><th scope="col">עד</th><th scope="col">סטטוס</th></tr></thead>
          <tbody>{prices.rows.map((p, i) => (<tr key={i}><th scope="row" className="num">{p.provider}</th><td className="num">{p.unit}</td><td className="num">${(p.price_micro_usd / 1_000_000).toFixed(4)} / {p.per_units}</td><td className="num">{d(p.effective_from)}</td><td className="num">{d(p.effective_to)}</td><td><StatusPill status={statusOf(COST_STATUS, p.status)} /></td></tr>))}</tbody>
        </table></div>
      )}
      {manageBudget ? (
        <ActionForm action="price.add" submit="הוספת גרסת מחיר" fields={[
          { name: "provider", label: "ספק", type: "text" }, { name: "unit", label: "יחידה (למשל llm_input_tokens)", type: "text" },
          { name: "priceMicroUsd", label: "מחיר בדולר", type: "number", scale: 1_000_000 }, { name: "perUnits", label: "לכל כמה יחידות", type: "number", value: 1000000 },
          { name: "effectiveFrom", label: "בתוקף מתאריך", type: "date", value: today }, { name: "sourceUrl", label: "קישור למקור המחיר", type: "url" },
        ]} />
      ) : null}
      {manage ? <ActionForm action="reconcile.add" submit="התאמה לחשבונית" fields={[{ name: "provider", label: "ספק", type: "text" }, { name: "month", label: "חודש", type: "date", value: monthStart() }, { name: "invoicedUsd", label: "סכום החשבונית בדולר", type: "number" }]} /> : null}
      {recon.rows.length > 0 ? (
        <div className="table-wrap"><table><thead><tr><th scope="col">ספק</th><th scope="col">חודש</th><th scope="col">חשבונית</th><th scope="col">נמדד</th></tr></thead>
          <tbody>{recon.rows.map((r, i) => (<tr key={i}><th scope="row" className="num">{r.provider}</th><td className="num">{d(r.period_month).slice(0, 7)}</td><td className="num">{usd(r.invoiced_micro_usd)}</td><td className="num">{usd(r.metered_micro_usd)}</td></tr>))}</tbody></table></div>
      ) : null}
      </Section>
      <Section title="מימון (ש״ח)" hint="כסף שהתקבל או הובטח לשירות. תרומות ניסוי מוצגות בנפרד ואינן כסף אמיתי.">
      <div className="kpis">
        <div className="kpi"><b className="num" data-testid="fund-received">{(ils.netReceivedMinor / 100).toFixed(2)}</b><small>התקבל נטו (אמיתי)</small></div>
        <div className="kpi"><b className="num">{(ils.pledgedMinor / 100).toFixed(2)}</b><small>הובטח וטרם התקבל</small></div>
        <div className="kpi"><b className="num">{(ils.allocatedMinor / 100).toFixed(2)}</b><small>הוקצה</small></div>
        <div className="kpi"><b className="num">{(ils.consumedMinor / 100).toFixed(2)}</b><small>נוצל</small></div>
        <div className="kpi"><b className="num" data-testid="fund-sandbox">{((ilsAll.netReceivedMinor - ils.netReceivedMinor) / 100).toFixed(2)}</b><small>תרומות ניסוי (אינן כסף אמיתי)</small></div>
        <div className="kpi"><b className="num">{fundedUsd === null ? "לא זמין" : fundedUsd}</b><small>דקות ממומנות: רק מכספים בדולר ולפי עלות מדודה, ללא שער המרה משוער</small></div>
      </div>
      </Section>
      <Section title="מענקים" hint="בקשות מימון מקרנות וגופים, והשלב שבו כל אחת נמצאת.">
      {grants.rows.length === 0 ? <Empty>אין עדיין רשומות.</Empty> : (
        <div className="table-wrap"><table><thead><tr><th scope="col">גורם מממן</th><th scope="col">תוכנית</th><th scope="col">שלב</th><th scope="col">סכום</th><th scope="col">מועד</th></tr></thead>
          <tbody>{grants.rows.map((g, i) => (<tr key={i}><th scope="row">{g.funder}</th><td>{g.program}</td><td><StatusPill status={statusOf(GRANT_STAGE, g.stage)} /></td><td className="num">{(g.amount_minor / 100).toFixed(0)} {g.currency}</td><td className="num">{d(g.deadline)}</td></tr>))}</tbody></table></div>
      )}
      {manage ? <ActionForm action="grant.add" submit="הוספת מענק" fields={[{ name: "funder", label: "גורם מממן", type: "text" }, { name: "program", label: "תוכנית", type: "text" }, { name: "stage", label: "שלב", type: "select", value: "prospect", options: ["prospect", "drafting", "submitted", "awarded", "declined", "reporting", "closed"].map((v) => ({ value: v, label: statusOf(GRANT_STAGE, v).label })) }, { name: "amountMinor", label: "סכום", type: "number", scale: 100, value: 0 }, { name: "currency", label: "מטבע", type: "select", value: "ILS", options: CUR }]} /> : null}
      </Section>
      <Section title="חסויות (דקות ממומנות)" hint="גופים שמממנים דקות שיחה.">
      {sponsors.rows.length === 0 ? <Empty>אין עדיין רשומות.</Empty> : (
        <div className="table-wrap"><table><thead><tr><th scope="col">נותן חסות</th><th scope="col">סכום</th><th scope="col">דקות שהובטחו</th><th scope="col">סטטוס</th></tr></thead>
          <tbody>{sponsors.rows.map((s, i) => (<tr key={i}><th scope="row">{s.sponsor_name}</th><td className="num">{(s.amount_minor / 100).toFixed(0)} {s.currency}</td><td className="num">{s.minutes_pledged}</td><td><StatusPill status={statusOf(SPONSOR_STATUS, s.status)} /></td></tr>))}</tbody></table></div>
      )}
      {manage ? <ActionForm action="sponsorship.add" submit="הוספת חסות" fields={[{ name: "sponsorName", label: "נותן חסות", type: "text" }, { name: "amountMinor", label: "סכום", type: "number", scale: 100, value: 0 }, { name: "currency", label: "מטבע", type: "select", value: "ILS", options: CUR }, { name: "minutesPledged", label: "דקות שהובטחו", type: "number", value: 0 }, { name: "status", label: "סטטוס", type: "select", value: "prospect", options: ["prospect", "pledged", "received", "canceled"].map((v) => ({ value: v, label: statusOf(SPONSOR_STATUS, v).label })) }]} /> : null}
      </Section>
      <Calculator />
    </AdminShell>
  );
}
