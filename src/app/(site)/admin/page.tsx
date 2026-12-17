import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/admin/guard";
import { BUDGET_LEVEL_HE, FLAG_HE, LATENCY_HE, LLM_NAME_HE, METRIC_HE, PERIOD_HE, SIM_PART_HE, STATUS_HE, statusOf } from "@/admin/labels";
import { getEnv, isSimulated } from "@/config/env";
import { getFlags } from "@/config/flags";
import { getModelPriority, llmModelName } from "@/config/routing";
import { getDb } from "@/db";
import { budgetStatus } from "@/reporting/budget";
import { counters, latencyReport, spendReport, type Cell, type Period } from "@/reporting/reports";
import { trafficReport, type TrafficReport } from "@/reporting/traffic";
import { activeGuestSessions, getKv } from "@/session/store";
import { AdminShell } from "@/components/admin/AdminShell";
import { TrafficChart } from "@/components/admin/TrafficChart";
import { pageRows, sourceRows } from "@/components/admin/traffic-rows";
import { BarTable, Delta, Empty, Meter, Pill, Section, StatusPill, Tile, TileNote, fmt } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "סקירה כללית", robots: { index: false, follow: false } };

const usd = (micro: number | null) => (micro === null ? "לא זמין" : `$${(micro / 1_000_000).toFixed(2)}`);
const show = (c: Cell, minutes = false) => (c.value === null ? STATUS_HE[c.status] : minutes ? String(Math.round(c.value / 60)) : String(c.value));
const PERIOD_IN_HE: Record<Period, string> = { day: "ביממה האחרונה", week: "בשבוע האחרון", month: "ב-30 הימים האחרונים" };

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
  // Visitors are counted by the site itself. A failure here must not hide the rest of the page.
  let traffic: { week: TrafficReport; month: TrafficReport } | null = null;
  try {
    const [week, month] = await Promise.all([trafficReport(7), trafficReport(30)]);
    traffic = { week, month };
  } catch {
    traffic = null;
  }
  const flags = await getFlags().catch(() => null);
  const sim = isSimulated();
  const env = getEnv();
  const answering = await getModelPriority().then((order) => order[0] ?? null).catch(() => null);
  const metric = (name: string) => data?.list.find((c) => c.metric === name);
  const avg = (() => {
    const s = metric("session_seconds")?.current.value;
    const n = metric("session_ended")?.current.value;
    return s && n ? `${(s / n / 60).toFixed(1)} דק׳` : "לא זמין";
  })();
  const tv = metric("voice_turn")?.current.value ?? 0;
  const tt = metric("turn")?.current.value ?? 0;
  const voicePct = tv + tt > 0 ? Math.round((tv / (tv + tt)) * 100) : null;
  const dist = voicePct === null ? "לא זמין" : `${voicePct}% קול · ${100 - voicePct}% טקסט`;
  const started = metric("session_started");
  const level = data ? statusOf(BUDGET_LEVEL_HE, data.budget.level) : null;
  const hasTraffic = Boolean(traffic && traffic.month.totals.views > 0);
  return (
    <AdminShell
      identity={identity}
      title="סקירה כללית"
      forbidden={forbidden}
      lead={
        <>
          מה קורה באתר במבט אחד: מבקרים, שיחות, הוצאה ומצב המערכת. הכול ספירות מצרפיות בלבד, ואין בממשק גישה לשיחות. עודכן לאחרונה: <span className="num" data-testid="last-updated">{new Date().toISOString().slice(0, 19).replace("T", " ")} UTC</span>
        </>
      }
    >
      {sim.any ? <div className="notice">רכיבים בסימולציה: {sim.parts.map((part) => SIM_PART_HE[part] ?? part).join(", ")}. נתוני סימולציה מוצגים בנפרד ואינם נחשבים כשימוש אמיתי.</div> : null}
      {error ? <div className="notice notice--warn" role="alert">{error}</div> : null}

      <div className="adm-tiles" data-testid="overview-tiles">
        <Tile label="מבקרים היום" value={traffic ? <span className="num">{fmt(traffic.week.today.visitors)}</span> : "לא זמין"} testId="tile-visitors-today">
          {traffic ? <TileNote><span className="num">{fmt(traffic.week.today.views)}</span> צפיות בעמודים היום</TileNote> : null}
        </Tile>
        <Tile label="מבקרים ב-7 הימים האחרונים" value={traffic ? <span className="num">{fmt(traffic.week.totals.visitors)}</span> : "לא זמין"} testId="tile-visitors-week">
          {traffic ? <Delta current={traffic.week.totals.visitors} previous={traffic.week.previous.visitors} versus="לעומת השבוע הקודם" /> : null}
        </Tile>
        <Tile label="צפיות בעמודים ב-7 הימים האחרונים" value={traffic ? <span className="num">{fmt(traffic.week.totals.views)}</span> : "לא זמין"} testId="tile-views-week">
          {traffic ? <Delta current={traffic.week.totals.views} previous={traffic.week.previous.views} versus="לעומת השבוע הקודם" /> : null}
        </Tile>
        <Tile label={`שיחות שהתחילו ${PERIOD_IN_HE[period]}`} value={started ? <span className="num">{show(started.current) || "0"}</span> : "לא זמין"} testId="tile-sessions">
          <TileNote>
            שיחות, לא אנשים{started?.simulated.value ? <> · בסימולציה: <span className="num">{show(started.simulated)}</span></> : null}
          </TileNote>
        </Tile>
        <Tile label="שיחות קול מול שיחות בכתב" small={voicePct === null} value={voicePct === null ? "אין עדיין נתונים" : <><span className="num">{voicePct}%</span> קול</>} testId="tile-voice-share">
          {voicePct === null ? null : <Meter pct={voicePct} label={`חלק הקול: ${voicePct}%`} />}
          <TileNote>{voicePct === null ? null : <><span className="num">{100 - voicePct}%</span> בכתב · </>}לפי מספר ההודעות {PERIOD_IN_HE[period]}</TileNote>
        </Tile>
        <Tile label="הוצאה החודש מול התקרה" small value={data ? <><span className="num">{usd(data.budget.spentMicroUsd)}</span> מתוך <span className="num">{usd(data.budget.capMicroUsd)}</span></> : "לא זמין"} testId="tile-budget">
          {data ? (
            <>
              {data.budget.capMicroUsd > 0 ? <Meter pct={data.budget.pct} label={`נוצלו ${Math.round(data.budget.pct)}% מהתקרה החודשית`} tone={data.budget.pct >= 75 ? "warn" : "normal"} /> : null}
              <TileNote>{data.budget.capMicroUsd > 0 ? <>נוצלו <span className="num">{Math.round(data.budget.pct)}%</span> · </> : null}{level!.label}</TileNote>
            </>
          ) : null}
        </Tile>
        <Tile label="מודל השפה שעונה עכשיו" small value={env.LLM_PROVIDER === "fake" ? "סימולציה" : answering ? LLM_NAME_HE[answering] ?? answering : "לא זמין"} testId="tile-model">
          <TileNote>
            {env.LLM_PROVIDER === "fake" ? "אין מודל אמיתי בסביבה הזאת" : answering ? <span className="num">{llmModelName(answering, env) ?? ""}</span> : "לא הוגדר מודל"}
          </TileNote>
        </Tile>
        <Tile
          label="מצב המערכת"
          small
          value={!flags ? "לא זמין" : flags.outage_mode ? <Pill tone="warn">מצב תקלה פעיל</Pill> : flags.new_ai_sessions ? <Pill tone="ok">פועלת כרגיל</Pill> : <Pill tone="warn">שיחות חדשות סגורות</Pill>}
          testId="tile-system"
        >
          {flags ? (
            <TileNote>
              {flags.outage_mode ? "מוצגת עזרה סטטית בלבד. " : ""}שיחות AI חדשות: {flags.new_ai_sessions && !flags.outage_mode ? "פתוחות" : "סגורות"}. עמוד העזרה זמין תמיד.
            </TileNote>
          ) : null}
        </Tile>
      </div>

      <Section title="מבקרים וצפיות ב-30 הימים האחרונים" hint="כל נקודה היא יום אחד. מעבר עם העכבר או נגיעה ביום מציגים את המספרים שלו." aside={<Link href="/admin/traffic">לכל נתוני התנועה</Link>}>
        {hasTraffic ? <TrafficChart series={traffic!.month.series} testId="overview-chart" /> : <Empty testId="overview-chart-empty">{traffic ? "אין עדיין נתונים. המספרים יופיעו כאן אחרי הכניסות הראשונות לאתר." : "נתוני התנועה אינם זמינים כרגע."}</Empty>}
      </Section>

      <div className="adm-cols">
        <Section title="מאיפה מגיעים" hint="המקורות המובילים ב-30 הימים האחרונים, לפי מספר המבקרים.">
          {hasTraffic && traffic!.month.bySource.length > 0 ? <BarTable rows={sourceRows(traffic!.month)} nameHeader="מקור" measure="visitors" limit={6} testId="overview-sources" /> : <Empty>אין עדיין נתונים.</Empty>}
        </Section>
        <Section title="העמודים הנצפים" hint="העמודים שנפתחו הכי הרבה ב-30 הימים האחרונים.">
          {hasTraffic && traffic!.month.byPage.length > 0 ? <BarTable rows={pageRows(traffic!.month)} nameHeader="עמוד" measure="views" limit={6} testId="overview-pages" /> : <Empty>אין עדיין נתונים.</Empty>}
        </Section>
      </div>

      <div className="adm-divider" id="all-metrics">
        <h2>כל המדדים</h2>
        <p className="adm-card__hint">הספירות המלאות של השיחות, הבטיחות, זמני התגובה וההוצאה. לחיצה על מדד פותחת את הפירוט שלו.</p>
        <nav className="row adm-seg" aria-label="תקופה">
          {(["day", "week", "month"] as const).map((p) => (
            <Link key={p} className={`btn btn--small ${p === period ? "btn--primary" : ""}`} href={`/admin?period=${p}`} aria-current={p === period ? "page" : undefined}>
              {PERIOD_HE[p]}
            </Link>
          ))}
        </nav>
      </div>
      {error ? null : !data ? (
        <p>טוען…</p>
      ) : (
        <>
          <Section title="עכשיו">
            <div className="kpis">
              <div className="kpi"><b className="num" data-testid="kpi-active">{data.active}</b><small>שיחות פעילות כרגע</small></div>
              <div className="kpi"><b>{avg}</b><small>משך שיחה ממוצע (שיחות שהסתיימו)</small></div>
              <div className="kpi"><b style={{ fontSize: "1rem" }}>{dist}</b><small>חלוקת קול וטקסט (לפי תורות)</small></div>
              <div className="kpi"><b>{data.db ? "תקין" : "תקלה"} · {data.kv ? "תקין" : "תקלה"}</b><small>מסד נתונים · תיאום סשנים</small></div>
            </div>
          </Section>
          <Section title={`מדדים (${PERIOD_HE[period]})`} hint="כל משבצת היא ספירה אחת בתקופה שנבחרה, עם השינוי מול התקופה שלפניה.">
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
          </Section>
          <Section title="זמני תגובה" hint="כמה זמן עובר עד שהמערכת מתחילה לענות. ״טיפוסי״ הוא הזמן שחצי מהמקרים מהירים ממנו; ״איטי״ הוא הזמן ש-95% מהמקרים מהירים ממנו.">
            {data.latency.length === 0 ? (
              <Empty>אין עדיין מדידות.</Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead><tr><th scope="col">מה נמדד</th><th scope="col">טיפוסי (עד, אלפיות שנייה)</th><th scope="col">איטי (עד, אלפיות שנייה)</th><th scope="col">מדידות אמת</th><th scope="col">מדידות סימולציה</th></tr></thead>
                  <tbody>
                    {data.latency.map((l) => (
                      <tr key={l.metric}><th scope="row">{LATENCY_HE[l.metric] ?? ""} <span className="num muted">{l.metric}</span></th><td className="num">{l.p50 ?? "לא זמין"}</td><td className="num">{l.p95 ?? "לא זמין"}</td><td className="num">{l.samples}</td><td className="num">{l.simulatedSamples}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Section>
          <Section title="הוצאה ותקציב (החודש)" hint={<>ההוצאה היא אומדן לפי המחירון שהוזן ב<Link href="/admin/finance">כספים ותקציב</Link>.</>}>
            <div className="kpis">
              <div className="kpi"><b className="num">{usd(data.spend.totalMicroUsd)}</b><small>הוצאה בפועל (אומדן לפי מחירון)</small></div>
              <div className="kpi"><b className="num">{usd(data.spend.forecastMonthMicroUsd)}</b><small>תחזית לסוף החודש</small></div>
              <div className="kpi"><b className="num">{usd(data.budget.capMicroUsd)}</b><small>תקרה מאושרת · מצב: {level!.label}</small></div>
              <div className="kpi"><b className="num">{usd(Math.max(0, data.budget.capMicroUsd - data.budget.spentMicroUsd))}</b><small>יתרת תקציב</small></div>
              <div className="kpi"><b className="num">{usd(data.spend.costPerMinuteMicroUsd)}</b><small>עלות לדקה (מדודה)</small></div>
              <div className="kpi"><b className="num">{usd(data.spend.costPerSessionMicroUsd)}</b><small>עלות לשיחה (מדודה)</small></div>
            </div>
          </Section>
          <Section title="מתגי הפעלה" hint="אילו חלקים במערכת פועלים כרגע. משנים אותם בעמוד ״תפעול ומתגים״.">
            <div className="adm-flags" data-testid="flags">
              {flags ? Object.entries(flags).map(([k, v]) => (
                <span key={k} className="adm-flags__item">
                  <span>{FLAG_HE[k] ?? k}</span>
                  <StatusPill status={{ label: v ? "פעיל" : "כבוי", tone: v ? (k === "outage_mode" ? "warn" : "ok") : "muted" }} />
                </span>
              )) : "לא זמין"}
            </div>
          </Section>
        </>
      )}
    </AdminShell>
  );
}
