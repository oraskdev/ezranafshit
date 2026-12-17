import type { Metadata } from "next";
import { requireAdminPage } from "@/admin/guard";
import { FLAG_KEYS, envFlags, getFlags } from "@/config/flags";
import { getDb } from "@/db";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Empty, Pill, Section, StatusPill } from "@/components/admin/ui";
import { FLAG_HE, INCIDENT_SEVERITY, INCIDENT_STATUS, statusOf } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "תפעול ומתגים", robots: { index: false, follow: false } };

export default async function OperationsPage() {
  const { identity, forbidden } = await requireAdminPage("manage_flags");
  if (forbidden) return <AdminShell identity={identity} title="תפעול ומתגים" forbidden>{null}</AdminShell>;
  const db = await getDb();
  const flags = await getFlags(0);
  const env = envFlags();
  const incidents = await db.query<{ id: string; kind: string; severity: string; status: string; summary: string; opened_at: string }>("SELECT id, kind, severity, status, summary, opened_at FROM incidents ORDER BY opened_at DESC LIMIT 30");
  const history = await db.query<{ key: string; old_value: string | null; new_value: string | null; changed_by: string; changed_at: string }>("SELECT key, old_value, new_value, changed_by, changed_at FROM config_history ORDER BY id DESC LIMIT 30");
  return (
    <AdminShell identity={identity} title="תפעול ומתגים" lead="כאן מפעילים ומכבים חלקים במערכת, רושמים תקלות ורואים מי שינה מה. עמוד העזרה ומספרי החירום נשארים זמינים בכל מצב.">
      <Section title="מתגי הפעלה" hint="כל מתג עצמאי, והשינוי נכנס לתוקף בתוך כמה שניות. מתגים שנעולים בהגדרות הסביבה אינם ניתנים להפעלה מכאן.">
      <div className="table-wrap"><table data-testid="flags-table">
        <thead><tr><th scope="col">מתג</th><th scope="col">ברירת מחדל בסביבה</th><th scope="col">מצב נוכחי</th><th scope="col">שינוי</th></tr></thead>
        <tbody>
          {FLAG_KEYS.map((k) => (
            <tr key={k} data-flag={k}>
              <th scope="row">{FLAG_HE[k]}<br /><span className="num muted">{k}</span></th>
              <td>{env[k] ? "פעיל" : "כבוי"}</td>
              <td><Pill tone={flags[k] ? (k === "outage_mode" ? "warn" : "ok") : "muted"} testId={`flag-${k}`}>{flags[k] ? "פעיל" : "כבוי"}</Pill></td>
              <td><ActionForm compact action="flag.set" submit={flags[k] ? "כיבוי" : "הפעלה"} fields={[{ name: "key", label: "", type: "hidden", value: k }, { name: "enabled", label: "", type: "hidden", value: !flags[k] }]} /></td>
            </tr>
          ))}
        </tbody>
      </table></div>
      </Section>
      <Section title="תקלות ואירועים" hint="רישום של תקלה או אירוע חריג, כדי שיהיה תיעוד מסודר של מה קרה ומתי טופל. בלי מידע אישי.">
      <ActionForm action="incident.open" submit="פתיחת אירוע" fields={[{ name: "kind", label: "סוג", type: "text" }, { name: "severity", label: "חומרה", type: "select", value: "medium", options: ["low", "medium", "high", "critical"].map((v) => ({ value: v, label: statusOf(INCIDENT_SEVERITY, v).label })) }, { name: "summary", label: "תיאור קצר (ללא מידע אישי)", type: "text" }]} />
      {incidents.rows.length === 0 ? <Empty>אין אירועים רשומים.</Empty> : (
        <div className="table-wrap"><table><thead><tr><th scope="col">נפתח</th><th scope="col">סוג</th><th scope="col">חומרה</th><th scope="col">סטטוס</th><th scope="col">תיאור</th><th scope="col">עדכון</th></tr></thead>
          <tbody>{incidents.rows.map((i) => (<tr key={i.id}><td className="num">{new Date(i.opened_at).toISOString().slice(0, 16).replace("T", " ")}</td><td>{i.kind}</td><td><StatusPill status={statusOf(INCIDENT_SEVERITY, i.severity)} /></td><td><StatusPill status={statusOf(INCIDENT_STATUS, i.status)} /></td><td>{i.summary}</td><td>{i.status !== "closed" ? <ActionForm compact action="incident.update" submit={i.status === "open" ? "סימון כמוכל" : "סגירה"} fields={[{ name: "id", label: "", type: "hidden", value: i.id }, { name: "status", label: "", type: "hidden", value: i.status === "open" ? "contained" : "closed" }]} /> : null}</td></tr>))}</tbody></table></div>
      )}
      </Section>
      <Section title="היסטוריית שינויים בהגדרות" hint="30 השינויים האחרונים במתגים ובהגדרות: מה השתנה, מתי ועל ידי מי.">
      {history.rows.length === 0 ? <Empty>אין עדיין שינויים.</Empty> : (
        <div className="table-wrap"><table data-testid="config-history"><thead><tr><th scope="col">מתי</th><th scope="col">הגדרה</th><th scope="col">ערך קודם</th><th scope="col">ערך חדש</th><th scope="col">מי</th></tr></thead>
          <tbody>{history.rows.map((h, i) => (<tr key={i}><td className="num">{new Date(h.changed_at).toISOString().slice(0, 16).replace("T", " ")}</td><td className="num">{h.key}</td><td className="num">{h.old_value ?? ""}</td><td className="num">{h.new_value ?? ""}</td><td className="num">{h.changed_by}</td></tr>))}</tbody></table></div>
      )}
      </Section>
    </AdminShell>
  );
}
