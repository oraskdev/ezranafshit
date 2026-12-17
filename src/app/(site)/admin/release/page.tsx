import type { Metadata } from "next";
import { can } from "@/admin/auth";
import { requireAdminPage } from "@/admin/guard";
import { getDb } from "@/db";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Meter, Section, StatusPill } from "@/components/admin/ui";
import { RELEASE_STATUS, statusOf } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "מוכנות לשחרור", robots: { index: false, follow: false } };
const RELEASE = "pilot-1";
const AREAS: [string, string][] = [["mental_health", "בריאות הנפש"], ["crisis_prevention", "מניעת משבר ואובדנות"], ["social_work", "עבודה סוציאלית"], ["security", "אבטחת מידע"], ["legal", "משפטי"], ["privacy", "פרטיות וספקים"], ["operations", "בעלות תפעולית"], ["funding", "תקציב ממומן"], ["owner_launch", "אישור השקה מפורש של הבעלים"]];

export default async function ReleasePage() {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  if (forbidden) return <AdminShell identity={identity} title="מוכנות לשחרור" forbidden>{null}</AdminShell>;
  const db = await getDb();
  const rows = await db.query<{ area: string; status: string; reviewer: string | null; evidence_url: string | null; decided_at: string | null }>("SELECT area, status, reviewer, evidence_url, decided_at FROM release_approvals WHERE release = $1", [RELEASE]);
  const by = new Map(rows.rows.map((r) => [r.area, r]));
  const approved = AREAS.filter(([a]) => by.get(a)?.status === "approved").length;
  return (
    <AdminShell identity={identity} title="מוכנות לשחרור" lead="מה צריך לקרות לפני שהשירות נפתח לציבור: תשעה תחומים, וכל אחד מהם צריך אישור של איש מקצוע עם שם וראיה.">
      <div className="notice notice--warn" data-testid="release-gate">שחרור לציבור חסום: אושרו {approved} מתוך {AREAS.length} תחומים. בדיקות אוטומטיות שעוברות אינן אישור לשחרור, והמערכת אינה מאשרת את עצמה. כל אישור דורש שם סוקר וקישור לראיה.</div>
      <Section title="אישורים לפי תחום" hint="״ממתין״ פירושו שעוד לא נרשמה החלטה.">
      <Meter pct={(approved / AREAS.length) * 100} label={`אושרו ${approved} מתוך ${AREAS.length} תחומים`} />
      <div className="table-wrap" style={{ marginBlockStart: "0.9rem" }}><table data-testid="release-table">
        <thead><tr><th scope="col">תחום</th><th scope="col">סטטוס</th><th scope="col">סוקר</th><th scope="col">ראיה</th><th scope="col">רישום החלטה (בעלים בלבד)</th></tr></thead>
        <tbody>
          {AREAS.map(([area, label]) => {
            const r = by.get(area);
            return (
              <tr key={area}><th scope="row">{label}</th><td><StatusPill status={statusOf(RELEASE_STATUS, r?.status ?? "pending")} /></td><td>{r?.reviewer ?? ""}</td><td>{r?.evidence_url ? <a href={r.evidence_url} rel="noopener noreferrer external">קישור</a> : ""}</td>
                <td>{can(identity.role, "approve_release") ? <ActionForm compact action="release.decide" submit="רישום" fields={[{ name: "release", label: "", type: "hidden", value: RELEASE }, { name: "area", label: "", type: "hidden", value: area }, { name: "status", label: "החלטה", type: "select", value: "approved", options: [{ value: "approved", label: "אושר" }, { value: "rejected", label: "נדחה" }] }, { name: "reviewer", label: "שם הסוקר ותפקידו", type: "text" }, { name: "evidenceUrl", label: "קישור לראיה", type: "url" }]} /> : null}</td></tr>
            );
          })}
        </tbody>
      </table></div>
      </Section>
    </AdminShell>
  );
}
