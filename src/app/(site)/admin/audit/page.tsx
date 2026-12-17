import type { Metadata } from "next";
import { verifyAuditChain } from "@/admin/audit";
import { requireAdminPage } from "@/admin/guard";
import { getDb } from "@/db";
import { AdminShell } from "@/components/admin/AdminShell";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "יומן ביקורת", robots: { index: false, follow: false } };

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const { identity, forbidden } = await requireAdminPage("view_audit");
  if (forbidden) return <AdminShell identity={identity} title="יומן ביקורת" forbidden>{null}</AdminShell>;
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const db = await getDb();
  const chain = await verifyAuditChain(db);
  const rows = await db.query<{ id: number; actor: string; actor_role: string; action: string; target: string | null; detail: unknown; created_at: string }>("SELECT id, actor, actor_role, action, target, detail, created_at FROM audit_events ORDER BY id DESC LIMIT 50 OFFSET $1", [(page - 1) * 50]);
  return (
    <AdminShell identity={identity} title="יומן ביקורת">
      <div className={`notice ${chain.ok ? "" : "notice--warn"}`} data-testid="audit-chain">שרשרת הגיבוב: {chain.ok ? "תקינה" : `נשברה ברשומה ${chain.brokenAt}`} · {chain.count} רשומות. היומן אינו כולל סיסמאות, מפתחות או תוכן של משתמשים.</div>
      {rows.rows.length === 0 ? <p className="muted">אין רשומות.</p> : (
        <div className="table-wrap"><table data-testid="audit-table">
          <thead><tr><th scope="col">#</th><th scope="col">מתי (UTC)</th><th scope="col">מי</th><th scope="col">תפקיד</th><th scope="col">פעולה</th><th scope="col">יעד</th><th scope="col">פרטים</th></tr></thead>
          <tbody>{rows.rows.map((r) => (<tr key={r.id}><td className="num">{r.id}</td><td className="num">{new Date(r.created_at).toISOString().slice(0, 19).replace("T", " ")}</td><td className="num">{r.actor}</td><td>{r.actor_role}</td><td className="num">{r.action}</td><td className="num">{r.target ?? ""}</td><td className="num">{typeof r.detail === "string" ? r.detail : JSON.stringify(r.detail)}</td></tr>))}</tbody>
        </table></div>
      )}
      <nav className="row" aria-label="עימוד" style={{ marginBlockStart: "0.8rem" }}>
        {page > 1 ? <a className="btn btn--small" href={`/admin/audit?page=${page - 1}`}>הקודם</a> : null}
        {rows.rows.length === 50 ? <a className="btn btn--small" href={`/admin/audit?page=${page + 1}`}>הבא</a> : null}
      </nav>
    </AdminShell>
  );
}
