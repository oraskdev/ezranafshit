import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/admin/guard";
import { METRIC_HE, PERIOD_HE, STATUS_HE } from "@/admin/labels";
import { isSimulated } from "@/config/env";
import { getFlags } from "@/config/flags";
import { getDb } from "@/db";
import { budgetStatus } from "@/reporting/budget";
import { counters, latencyReport, spendReport, type Cell, type Period } from "@/reporting/reports";
import { activeGuestSessions, getKv } from "@/session/store";
import { AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "לוח מחוונים", robots: { index: false, follow: false } };

const usd = (micro: number | null) => (micro === null ? "לא זמין" : `$${(micro / 1_000_000).toFixed(2)}`);
const show = (c: Cell, minutes = false) => (c.value === null ? STATUS_HE[c.status] : minutes ? String(Math.round(c.value / 60)) : String(c.value));

export default async function AdminDashboard({ searchParams }: { searchParams: Promise<{ period?: string }> }) {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  const sp = await searchParams;
  const period = (["day", "week", "month"].includes(sp.period ?? "") ? sp.period : "week") as Period;
  let error: string | null = null;
  let data: { list: Awaited<ReturnType<typeof counters>>; latency: Awaited<ReturnType<typeof latencyReport>>; spend: Awaited<ReturnType<typeof spendReport>>; budget: Awaited<ReturnType<typeof budgetStatus>>; active: number; db: boolean; kv: boolean } | null = null;
  try {
    const db = await getDb();
    const [list, latency, spend, budget, active, kv] = await Promise.all([counters(period), latencyReport(period), spendReport(), budgetStatus(db), activeGuestSessions(), getKv().ping()]);
    data = { list, latency, spend, budget, active, db: true, kv };
  } catch {
    error = "טעינת הנתונים נכשלה. ייתכן שמסד הנתונים אינו זמין.";
  }
  const flags = await getFlags().catch(() => null);
  const sim = isSimulated();
  const avg = (() => {
    const s = data?.list.find((c) => c.metric === "session_seconds")?.current.value;
    const n = data?.list.find((c) => c.metric === "session_ended")?.current.value;
    return s && n ? `${(s / n / 60).toFixed(1)} דק׳` : "לא זמין";
  })();
  const dist = (() => {
    const tv = data?.list.find((c) => c.metric === "voice_turn")?.current.value ?? 0;
    const tt = data?.list.find((c) => c.metric === "turn")?.current.value ?? 0;
    return tv + tt > 0 ? `${Math.round((tv / (tv + tt)) * 100)}% קול · ${Math.round((tt / (tv + tt)) * 100)}% טקסט` : "לא זמין";
  })();
  return (
    <AdminShell identity={identity} title="לוח מחוונים" forbidden={forbidden}>
      <p className="muted">
        נתונים מצרפיים בלבד. אין בממשק גישה לשיחות. עודכן לאחרונה: <span className="num" data-testid="last-updated">{new Date().toISOString().slice(0, 19).replace("T", " ")} UTC</span>
      </p>
      {sim.any ? <div className="notice">רכיבים בסימולציה: {sim.parts.join(", ")}. נתוני סימולציה מוצגים בנפרד ואינם נחשבים כשימוש אמיתי.</div> : null}
      <nav className="row" aria-label="תקופה">
        {(["day", "week", "month"] as const).map((p) => (
          <Link key={p} className={`btn btn--small ${p === period ? "btn--primary" : ""}`} href={`/admin?period=${p}`} aria-current={p === period ? "page" : undefined}>
            {PERIOD_HE[p]}
          </Link>
        ))}
      </nav>
      {error ? (
        <div className="notice notice--warn" role="alert">{error}</div>
      ) : !data ? (
        <p>טוען…</p>
      ) : (
        <>
          <h2>עכשיו</h2>
          <div className="kpis">
            <div className="kpi"><b className="num" data-testid="kpi-active">{data.active}</b><small>שיחות פעילות כרגע</small></div>
            <div className="kpi"><b>{avg}</b><small>משך שיחה ממוצע (שיחות שהסתיימו)</small></div>
            <div className="kpi"><b style={{ fontSize: "1rem" }}>{dist}</b><small>חלוקת קול וטקסט (לפי תורות)</small></div>
            <div className="kpi"><b>{data.db ? "תקין" : "תקלה"} · {data.kv ? "תקין" : "תקלה"}</b><small>מסד נתונים · תיאום סשנים</small></div>
          </div>
          <h2>מדדים ({PERIOD_HE[period]})</h2>
          <div className="kpis" data-testid="kpis">
            {data.list.map((c) => (
              <Link key={c.metric} className="kpi" href={`/admin/metric/${c.metric}?period=${period}`} data-metric={c.metric}>
                <b className="num">{show(c.current, c.metric === "session_seconds")}</b>
                <small>{METRIC_HE[c.metric]?.label ?? c.metric}</small>
                <small>
                  {c.trendPct === null ? "אין השוואה" : `${c.trendPct > 0 ? "+" : ""}${c.trendPct}% מול התקופה הקודמת`}
                  {c.simulated.value ? ` · סימולציה: ${show(c.simulated, c.metric === "session_seconds")}` : ""}
                </small>
                {METRIC_HE[c.metric]?.note ? <small>{METRIC_HE[c.metric]!.note}</small> : null}
              </Link>
            ))}
          </div>
          <h2>זמני תגובה</h2>
          {data.latency.length === 0 ? (
            <p className="muted">אין עדיין מדידות.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead><tr><th scope="col">מדד</th><th scope="col">חציון (עד, מ״ש)</th><th scope="col">אחוזון 95 (עד, מ״ש)</th><th scope="col">דגימות אמת</th><th scope="col">דגימות סימולציה</th></tr></thead>
                <tbody>
                  {data.latency.map((l) => (
                    <tr key={l.metric}><th scope="row" className="num">{l.metric}</th><td className="num">{l.p50 ?? "לא זמין"}</td><td className="num">{l.p95 ?? "לא זמין"}</td><td className="num">{l.samples}</td><td className="num">{l.simulatedSamples}</td></tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <h2>הוצאה ותקציב (החודש)</h2>
          <div className="kpis">
            <div className="kpi"><b className="num">{usd(data.spend.totalMicroUsd)}</b><small>הוצאה בפועל (אומדן לפי מחירון)</small></div>
            <div className="kpi"><b className="num">{usd(data.spend.forecastMonthMicroUsd)}</b><small>תחזית לסוף החודש</small></div>
            <div className="kpi"><b className="num">{usd(data.budget.capMicroUsd)}</b><small>תקרה מאושרת · מצב: {data.budget.level}</small></div>
            <div className="kpi"><b className="num">{usd(Math.max(0, data.budget.capMicroUsd - data.budget.spentMicroUsd))}</b><small>יתרת תקציב</small></div>
            <div className="kpi"><b className="num">{usd(data.spend.costPerMinuteMicroUsd)}</b><small>עלות לדקה (מדודה)</small></div>
            <div className="kpi"><b className="num">{usd(data.spend.costPerSessionMicroUsd)}</b><small>עלות לשיחה (מדודה)</small></div>
          </div>
          <h2>מתגים</h2>
          <p className="muted" data-testid="flags">{flags ? Object.entries(flags).map(([k, v]) => `${k}: ${v ? "פעיל" : "כבוי"}`).join(" · ") : "לא זמין"}</p>
        </>
      )}
    </AdminShell>
  );
}
