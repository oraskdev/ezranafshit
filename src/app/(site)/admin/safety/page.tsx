import type { Metadata } from "next";
import { can } from "@/admin/auth";
import { requireAdminPage } from "@/admin/guard";
import { getPack, isStale, listCountries } from "@/countries";
import { promptFingerprint } from "@/conversation/prompts";
import { getDb } from "@/db";
import { resourceOverlay } from "@/resources/overlay";
import { ENGINE_VERSION } from "@/safety/engine";
import { OUTPUT_RULES_VERSION } from "@/safety/output";
import { RESPONSES_VERSION, REVIEW_STATUS } from "@/safety/responses";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Pill, Section, StatusPill } from "@/components/admin/ui";
import { COUNTRY_STATUS, PROMPT_STATUS, RESOURCE_STATUS, RESPONSE_REVIEW_HE, statusOf } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "בטיחות ומאגר סיוע", robots: { index: false, follow: false } };

function reviewDates(now = new Date()) {
  return { today: now.toISOString().slice(0, 10), plus90: new Date(now.getTime() + 90 * 86_400_000).toISOString().slice(0, 10) };
}

export default async function SafetyPage() {
  const { identity, forbidden } = await requireAdminPage("review_resources");
  if (forbidden) return <AdminShell identity={identity} title="בטיחות ומאגר סיוע" forbidden>{null}</AdminShell>;
  const overlay = await resourceOverlay(0);
  const db = await getDb();
  const fp = promptFingerprint();
  const prompt = await db.query<{ status: string; reviewer: string | null; sha256: string }>("SELECT status, reviewer, sha256 FROM prompt_versions WHERE name = $1 AND version = $2", [fp.name, fp.version]);
  const p = prompt.rows[0];
  const promptStatus = p && p.sha256 === fp.sha256 ? p.status : "draft";
  const il = getPack("IL")!;
  const { today, plus90 } = reviewDates();
  return (
    <AdminShell identity={identity} title="בטיחות ומאגר סיוע" lead="מה מגן על המשתמשים בשיחה, אילו מספרי סיוע מוצגים לציבור ומי אישר אותם, ובאילו מדינות השירות פתוח.">
      <Section title="רכיבי הבטיחות והגרסאות שלהם" hint="ארבעת החלקים ששומרים על שיחה בטוחה. מספר הגרסה מאפשר לדעת בדיוק מה פעל בכל רגע.">
      <ul className="adm-list">
        <li><strong>כללים קבועים לזיהוי מצוקה</strong> (פועלים תמיד, בלי בינה מלאכותית): <span className="num">{ENGINE_VERSION}</span></li>
        <li><strong>סינון התשובות של המודל</strong> לפני שהן מגיעות למשתמש: <span className="num">{OUTPUT_RULES_VERSION}</span></li>
        <li><strong>תשובות מוכנות מראש למצבי סיכון</strong>: <span className="num">{RESPONSES_VERSION}</span> (עברית: {RESPONSE_REVIEW_HE[REVIEW_STATUS.he] ?? REVIEW_STATUS.he}; ערבית ורוסית: {RESPONSE_REVIEW_HE[REVIEW_STATUS.ar] ?? REVIEW_STATUS.ar})</li>
        <li><strong>ההנחיות למודל (פרומפט)</strong>: <span className="num">{fp.name}@{fp.version}</span> · טביעת אצבע <span className="num">{fp.sha256.slice(0, 12)}</span> · <StatusPill status={statusOf(PROMPT_STATUS, promptStatus)} testId="prompt-status" />{p?.reviewer ? ` · סוקר: ${p.reviewer}` : ""}</li>
      </ul>
      {can(identity.role, "review_prompts") ? <ActionForm action="prompt.review" submit="עדכון סטטוס הפרומפט" fields={[{ name: "decision", label: "החלטה", type: "select", value: "reviewed", options: [{ value: "reviewed", label: "נסקר" }, { value: "active", label: "פעיל" }, { value: "retired", label: "הוצא משימוש" }] }]} /> : null}
      </Section>
      <Section title="מאגר הסיוע: ישראל" hint="כל רשומה נבדקה אוטומטית מול המקור. רק אישור של סוקר אנושי הופך אותה ל״מאושרת״. רשומה שתוקפה פג מוסתרת מהציבור עד לאימות מחדש.">
      <div className="table-wrap"><table data-testid="resources-table">
        <thead><tr><th scope="col">שירות</th><th scope="col">מספר</th><th scope="col">סטטוס</th><th scope="col">נבדק</th><th scope="col">תוקף</th><th scope="col">מקור</th><th scope="col">החלטת סוקר</th></tr></thead>
        <tbody>
          {il.resources.map((r) => {
            const status = overlay.status?.[r.id] ?? r.status;
            return (
              <tr key={r.id} data-resource={r.id}>
                <th scope="row">{r.serviceName.he}{r.note ? <><br /><span className="muted" dir="auto" style={{ fontWeight: 400 }}>{r.note}</span></> : null}</th>
                <td className="num">{r.phone ?? ""}</td>
                <td data-testid={`status-${r.id}`}><StatusPill status={statusOf(RESOURCE_STATUS, status)} />{isStale(r) ? <> <Pill tone="warn">פג תוקף</Pill></> : null}{overlay.reviewer?.[r.id] ? <><br /><span className="num muted">{overlay.reviewer[r.id]}</span></> : null}</td>
                <td className="num">{r.verifiedOn}</td>
                <td className="num">{r.expiresOn}</td>
                <td><a href={r.sourceUrl} rel="noopener noreferrer external">מקור</a></td>
                <td><ActionForm compact action="resource.review" submit="שמירה" fields={[{ name: "id", label: "", type: "hidden", value: r.id }, { name: "decision", label: "החלטה", type: "select", value: "approved", options: [{ value: "approved", label: "מאושר" }, { value: "pending_review", label: "ממתין" }, { value: "withdrawn", label: "הוסר" }] }, { name: "verifiedOn", label: "נבדק", type: "date", value: today }, { name: "expiresOn", label: "תוקף עד", type: "date", value: plus90 }]} /></td>
              </tr>
            );
          })}
        </tbody>
      </table></div>
      </Section>
      <Section title="מדינות" hint="באילו מדינות השירות מתוכנן, נבדק או מאושר. שינוי סטטוס דורש הרשאת בעלים וקישור לראיות.">
      <div className="table-wrap"><table data-testid="countries-table">
        <thead><tr><th scope="col">מדינה</th><th scope="col">סטטוס</th><th scope="col">רשומות</th><th scope="col">גיל מינימום</th><th scope="col">שינוי (נדרשת הרשאת בעלים)</th></tr></thead>
        <tbody>
          {listCountries().map((c) => (
            <tr key={c.code}><th scope="row">{c.name.he} <span className="num">({c.code})</span></th><td><StatusPill status={statusOf(COUNTRY_STATUS, overlay.countryStatus?.[c.code] ?? c.status)} /></td><td className="num">{c.resources.length}</td><td className="num">{c.minAge}</td>
              <td>{can(identity.role, "approve_country") ? <ActionForm compact action="country.set" submit="שמירה" fields={[{ name: "country", label: "", type: "hidden", value: c.code }, { name: "status", label: "סטטוס", type: "select", value: overlay.countryStatus?.[c.code] ?? c.status, options: ["planned", "review_candidate", "approved", "suspended"].map((v) => ({ value: v, label: statusOf(COUNTRY_STATUS, v).label })) }, { name: "evidenceUrl", label: "קישור לראיות אישור", type: "url" }]} /> : null}</td></tr>
          ))}
        </tbody>
      </table></div>
      </Section>
    </AdminShell>
  );
}
