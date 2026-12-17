import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/admin/guard";
import { ARTICLE_TRANSITIONS, allArticles } from "@/content/articles";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Empty, Section, StatusPill } from "@/components/admin/ui";
import { ARTICLE_STATUS, LOCALE_HE, statusOf } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "תוכן", robots: { index: false, follow: false } };
const STATUS_HE: Record<string, string> = { draft: "טיוטה", in_review: "בסקירה", approved: "אושר", published: "פורסם", withdrawn: "הוסר" };

export default async function ContentPage() {
  const { identity, forbidden } = await requireAdminPage("review_content");
  if (forbidden) return <AdminShell identity={identity} title="תוכן" forbidden>{null}</AdminShell>;
  const articles = await allArticles();
  return (
    <AdminShell identity={identity} title="תוכן" lead="כל המאמרים באתר והשלב שבו כל אחד נמצא. רק מאמר שפורסם מוצג לציבור ונכלל במפת האתר.">
      <Section title="מאמרים" hint="המסלול של כל מאמר: טיוטה ← בסקירה ← אושר ← פורסם ← הוסר. עדכון הטקסט (גרסה חדשה) מחזיר אותו לטיוטה.">
      {articles.length === 0 ? <Empty>אין עדיין מאמרים.</Empty> : null}
      <div className="table-wrap adm-scroll"><table data-testid="articles-table">
        <thead><tr><th scope="col">מאמר</th><th scope="col">שפה</th><th scope="col">גרסה</th><th scope="col">סטטוס</th><th scope="col">סוקר</th><th scope="col">מספר מקורות</th><th scope="col">פעולה</th></tr></thead>
        <tbody>
          {articles.map((a) => (
            <tr key={`${a.locale}/${a.slug}`} data-article={a.slug}>
              <th scope="row"><Link href={`/resources/${a.locale}/${a.slug}`}>{a.title}</Link></th>
              <td>{LOCALE_HE[a.locale] ?? a.locale}</td><td className="num">{a.revision}</td>
              <td data-testid={`article-status-${a.slug}`}><StatusPill status={statusOf(ARTICLE_STATUS, a.status)} /></td>
              <td className="num">{a.reviewer ?? ""}</td><td className="num">{a.sources.length}</td>
              <td>{ARTICLE_TRANSITIONS[a.status].length > 0 ? <ActionForm compact action="article.transition" submit="ביצוע" fields={[{ name: "slug", label: "", type: "hidden", value: a.slug }, { name: "locale", label: "", type: "hidden", value: a.locale }, { name: "to", label: "מעבר ל", type: "select", value: ARTICLE_TRANSITIONS[a.status][0], options: ARTICLE_TRANSITIONS[a.status].map((s) => ({ value: s, label: STATUS_HE[s]! })) }]} /> : null}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      </Section>
    </AdminShell>
  );
}
