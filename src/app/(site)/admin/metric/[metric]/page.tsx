import type { Metadata } from "next";
import Link from "next/link";
import { can } from "@/admin/auth";
import { requireAdminPage } from "@/admin/guard";
import { DIM_HE, METRIC_HE, PERIOD_HE, STATUS_HE } from "@/admin/labels";
import { detail, type Cell, type DetailReport, type Dimension, type Period } from "@/reporting/reports";
import { AdminShell } from "@/components/admin/AdminShell";
import { Section } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "פירוט מדד", robots: { index: false, follow: false } };

type SP = { period?: string; groupBy?: string; sort?: string; dir?: string; page?: string; filterDim?: string; filterValue?: string };

export default async function MetricDetail({ params, searchParams }: { params: Promise<{ metric: string }>; searchParams: Promise<SP> }) {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  const { metric } = await params;
  const sp = await searchParams;
  const period = (["day", "week", "month"].includes(sp.period ?? "") ? sp.period : "week") as Period;
  const groupBy = (["day", "country", "language", "channel"].includes(sp.groupBy ?? "") ? sp.groupBy : "day") as Dimension | "day";
  const sort = sp.sort === "value" ? "value" : sp.sort === "key" ? "key" : groupBy === "day" ? "key" : "value";
  const dir = sp.dir === "asc" ? "asc" : "desc";
  const page = Math.max(1, Number(sp.page) || 1);
  const filter = sp.filterDim && sp.filterValue && sp.filterDim !== groupBy ? { dimension: sp.filterDim as Dimension, value: sp.filterValue.slice(0, 20) } : {};
  const minutes = metric === "session_seconds";
  const cell = (c: Cell) => (c.value === null ? STATUS_HE[c.status] : minutes ? Math.round(c.value / 60) : c.value);
  let report: DetailReport | null = null;
  let error = false;
  try {
    report = await detail({ metric, groupBy, period, filter, sort, dir, page });
  } catch {
    error = true;
  }
  const qs = (over: Record<string, string | number>) => {
    const q = new URLSearchParams({ period, groupBy, sort, dir, ...(filter.dimension ? { filterDim: filter.dimension, filterValue: filter.value! } : {}) });
    for (const [k, v] of Object.entries(over)) q.set(k, String(v));
    return `/admin/metric/${metric}?${q.toString()}`;
  };
  const sortLink = (col: "key" | "value", label: string) => (
    <Link href={qs({ sort: col, dir: sort === col && dir === "desc" ? "asc" : "desc", page: 1 })} aria-label={`מיון לפי ${label}`} data-sort={col}>
      {label} {sort === col ? (dir === "asc" ? "▲" : "▼") : ""}
    </Link>
  );
  return (
    <AdminShell
      identity={identity}
      title={METRIC_HE[metric]?.label ?? metric}
      forbidden={forbidden}
      lead={
        <>
          {METRIC_HE[metric]?.note ? `${METRIC_HE[metric]!.note}. ` : ""}כדי שאי אפשר יהיה לזהות אדם מתוך המספרים, תאים עם פחות מ-5 מוסתרים, וערכים בפירוט ובסינון מוסטים בעד ±2 (הסטה קבועה לכל תא). הסכום הכולל בסקירה הכללית מדויק. עודכן: <span className="num">{report?.generatedAt.slice(0, 19).replace("T", " ") ?? "לא זמין"}</span>
        </>
      }
    >
      <p><Link className="btn btn--small btn--quiet" href={`/admin?period=${period}#all-metrics`}>חזרה לכל המדדים</Link></p>
      <nav className="row adm-seg" aria-label="תקופה ופירוט">
        {(["day", "week", "month"] as const).map((p) => (
          <Link key={p} className={`btn btn--small ${p === period ? "btn--primary" : ""}`} href={qs({ period: p, page: 1 })}>{PERIOD_HE[p]}</Link>
        ))}
        {(["day", "country", "language", "channel"] as const).map((g) => (
          <Link key={g} className={`btn btn--small ${g === groupBy ? "btn--primary" : ""}`} href={`/admin/metric/${metric}?period=${period}&groupBy=${g}`} data-groupby={g}>לפי {DIM_HE[g]}</Link>
        ))}
        {can(identity.role, "export_csv") ? (
          <a className="btn btn--small" href={`/api/admin/export?metric=${metric}&groupBy=${groupBy}&period=${period}${filter.dimension ? `&filterDim=${filter.dimension}&filterValue=${filter.value}` : ""}`} data-testid="export-csv">ייצוא CSV</a>
        ) : null}
      </nav>
      <form method="get" className="row card card--soft" aria-label="סינון">
        <input type="hidden" name="period" value={period} />
        <input type="hidden" name="groupBy" value={groupBy} />
        <div style={{ flex: "1 1 8rem" }}>
          <label htmlFor="fd">סינון לפי (ממד אחד בלבד)</label>
          <select id="fd" name="filterDim" defaultValue={filter.dimension ?? ""}>
            <option value="">ללא</option>
            {(["country", "language", "channel"] as const).filter((d) => d !== groupBy).map((d) => (<option key={d} value={d}>{DIM_HE[d]}</option>))}
          </select>
        </div>
        <div style={{ flex: "1 1 8rem" }}>
          <label htmlFor="fv">ערך</label>
          <input id="fv" name="filterValue" type="text" defaultValue={filter.value ?? ""} dir="ltr" placeholder="IL / he / voice" />
        </div>
        <button className="btn btn--small" type="submit" style={{ alignSelf: "end" }}>סינון</button>
      </form>
      {error ? (
        <div className="notice notice--warn" role="alert" data-testid="detail-error">לא ניתן להציג את הדוח המבוקש.</div>
      ) : !report || report.rows.length === 0 ? (
        <div className="notice" data-testid="detail-empty">אין נתונים לתקופה ולסינון שנבחרו.</div>
      ) : (
        <>
          <Section title={`פירוט לפי ${DIM_HE[groupBy]}`} hint="לחיצה על כותרת עמודה ממיינת לפיה.">
          <div className="table-wrap">
            <table data-testid="detail-table">
              <thead>
                <tr>
                  <th scope="col">{sortLink("key", DIM_HE[groupBy]!)}</th>
                  <th scope="col">{sortLink("value", minutes ? "דקות" : "ערך")}</th>
                  <th scope="col">תקופה קודמת</th>
                  <th scope="col">סימולציה</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.key}>
                    <th scope="row" className="num">{r.key}</th>
                    <td className="num" data-status={r.current.status}>{cell(r.current)}</td>
                    <td className="num">{cell(r.previous)}</td>
                    <td className="num">{cell(r.simulated)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <nav className="row" aria-label="עימוד" style={{ marginBlockStart: "0.8rem" }}>
            {page > 1 ? <Link className="btn btn--small" href={qs({ page: page - 1 })}>הקודם</Link> : null}
            <span className="muted">עמוד {page} מתוך {Math.max(1, Math.ceil(report.total / report.pageSize))}</span>
            {page * report.pageSize < report.total ? <Link className="btn btn--small" href={qs({ page: page + 1 })}>הבא</Link> : null}
          </nav>
          </Section>
        </>
      )}
    </AdminShell>
  );
}
