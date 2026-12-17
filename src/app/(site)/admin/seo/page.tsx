import type { Metadata } from "next";
import Link from "next/link";
import { can } from "@/admin/auth";
import { requireAdminPage } from "@/admin/guard";
import { brand } from "@/config/brand";
import { getEnv } from "@/config/env";
import { allArticles } from "@/content/articles";
import { indexingAllowed, publicPilot, seoResearch } from "@/content/seo";
import { LOCALES, LOCALE_META } from "@/i18n";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Empty, Section } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "קידום בחיפוש", robots: { index: false, follow: false } };
const STATUSES = ["draft", "in_review", "approved", "published", "withdrawn"] as const;
const STATUS_HE: Record<string, string> = { draft: "טיוטה", in_review: "בסקירה", approved: "אושר", published: "פורסם", withdrawn: "הוסר" };
const NEXT_HE: Record<string, string> = { draft: "העברת כל הטיוטות לסקירה", in_review: "אישור כל מה שבסקירה", approved: "פרסום כל המאושרים" };

export default async function SeoPage() {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  if (forbidden) return <AdminShell identity={identity} title="קידום בחיפוש" forbidden>{null}</AdminShell>;
  const env = getEnv();
  const articles = await allArticles();
  const research = seoResearch();
  const review = can(identity.role, "review_content");
  const slugs = [...new Set(articles.map((a) => a.slug))].sort();
  const count = (locale: string, status: string) => articles.filter((a) => a.locale === locale && a.status === status).length;
  const blockers: string[] = [];
  const pilot = publicPilot();
  if (env.APP_ENV !== "production" && !pilot) blockers.push(`הסביבה היא ${env.APP_ENV === "staging" ? "סביבת בדיקה פרטית" : env.APP_ENV}: כל האתר מאחורי כניסה ומסומן ״לא לאינדוקס״. כדי לפתוח: PUBLIC_PILOT=true ו-ALLOW_INDEXING=true.`);
  if (!env.ALLOW_INDEXING) blockers.push("המתג ALLOW_INDEXING כבוי.");
  if (!pilot && !articles.some((a) => a.status === "published")) blockers.push("אין עדיין מאמר שפורסם. בסביבת ייצור רק מאמרים שפורסמו נכנסים למפת האתר.");
  return (
    <AdminShell
      identity={identity}
      title="קידום בחיפוש"
      lead={
        <>
          האם מנועי החיפוש יכולים למצוא את האתר, כמה תוכן יש בכל שפה, ומי מופיע היום בחיפושים הרלוונטיים. אין באתר קוד מעקב של צד שלישי (לא Google Analytics ולא Clarity), וכך זה נשאר. חשיפות וקליקים רואים ישירות אצל מנועי החיפוש:{" "}
          <a href="https://search.google.com/search-console" rel="noopener noreferrer external">Google Search Console</a> ו-
          <a href="https://www.bing.com/webmasters" rel="noopener noreferrer external">Bing Webmaster Tools</a>. מפת האתר לשליחה שם: <span className="num" dir="ltr">https://{brand.domain}/sitemap.xml</span>. מספרי המבקרים שהאתר סופר בעצמו נמצאים ב<Link href="/admin/traffic">תנועה ומבקרים</Link>.
        </>
      }
    >
      <Section title="האם האתר מופיע בחיפוש" hint="״אינדוקס״ הוא הרישום של האתר במאגר של מנוע החיפוש. בלי זה האתר אינו מופיע בתוצאות.">
      {indexingAllowed() && blockers.length === 0 ? (
        <div className="notice" data-testid="seo-indexable">האתר פתוח לאינדוקס. העמודים והמאמרים בכל השפות מופיעים במפת האתר (sitemap.xml) עם קישורי שפות.</div>
      ) : (
        <div className="notice notice--warn" data-testid="seo-blocked">
          <strong>מנועי החיפוש אינם יכולים לאנדקס את האתר כרגע.</strong>
          <ul>{blockers.map((b) => <li key={b}>{b}</li>)}</ul>
          פתיחה לציבור היא החלטה של הבעלים, והיא דורשת סביבת ייצור ואישור של התכנים.
        </div>
      )}
      </Section>

      <Section title="כמה תוכן יש בכל שפה" hint="מספר המאמרים בכל שלב של הדרך לפרסום. רק מאמרים שפורסמו גלויים לציבור ולמנועי החיפוש.">
      <div className="table-wrap"><table data-testid="seo-inventory">
        <thead><tr><th scope="col">שפה</th>{STATUSES.map((s) => <th key={s} scope="col">{STATUS_HE[s]}</th>)}<th scope="col">סה״כ</th><th scope="col">עמוד השפה</th></tr></thead>
        <tbody>
          {LOCALES.map((l) => (
            <tr key={l}>
              <th scope="row">{LOCALE_META[l].nativeName}{LOCALE_META[l].review === "machine_draft_pending_human_review" ? " · תרגום מכונה, טרם נבדק" : ""}</th>
              {STATUSES.map((s) => <td key={s} className="num">{count(l, s)}</td>)}
              <td className="num">{articles.filter((a) => a.locale === l).length}</td>
              <td>{articles.some((a) => a.locale === l) ? <Link href={`/resources/${l}`}>/resources/{l}</Link> : "—"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="muted">סה״כ {slugs.length} נושאים ו-{articles.length} עמודי מאמר. כל מאמר עובר: טיוטה ← בסקירה ← אושר ← פורסם. מי שלוחץ נרשם כסוקר של המאמר. מעבר של מאמר בודד נעשה ב<Link href="/admin/content">תוכן</Link>.</p>
      {review ? (
        <div className="stack">
          {(["draft", "in_review", "approved"] as const).map((from) => (
            <ActionForm key={from} compact action="article.bulk" submit={NEXT_HE[from]!} fields={[
              { name: "from", label: "", type: "hidden", value: from },
              { name: "confirm", label: "", type: "hidden", value: true },
              { name: "locale", label: "שפה", type: "select", value: "he", options: LOCALES.map((l) => ({ value: l, label: `${LOCALE_META[l].nativeName} (${count(l, from)})` })) },
            ]} />
          ))}
          <p className="muted">הטקסטים נכתבו בסיוע בינה מלאכותית על סמך מקורות ציבוריים, והתרגומים לערבית ולרוסית הם תרגום מכונה. מומלץ שאיש מקצוע ודובר השפה יקראו אותם לפני פרסום.</p>
        </div>
      ) : null}
      </Section>

      <Section title="מי מופיע היום בחיפושים הרלוונטיים" hint="אתרים אחרים שנראו בתוצאות החיפוש בנושאים של האתר, ומה מקנה להם נראות.">
      {!research ? <Empty testId="seo-no-research">מחקר המתחרים עדיין לא נשמר.</Empty> : (
        <>
          <p className="muted">נבדק בתאריך <span className="num">{research.checkedOn}</span>. אלה אתרים שנראו בתוצאות חיפוש; אין כאן נתוני דירוג או נפח חיפוש, כי הם לא נמדדו.</p>
          <details>
            <summary>איך נעשתה הבדיקה</summary>
            <p className="muted" dir="auto">{research.method}</p>
          </details>
          <div className="table-wrap adm-scroll"><table data-testid="seo-competitors">
            <thead><tr><th scope="col">אתר</th><th scope="col">סוג</th><th scope="col">שפות</th><th scope="col">מה מקנה לו נראות</th><th scope="col">נראה בחיפושים</th></tr></thead>
            <tbody>
              {research.competitors.map((c) => (
                <tr key={c.url}>
                  <th scope="row"><a href={c.url} rel="noopener noreferrer external nofollow" dir="auto">{c.name}</a></th>
                  <td dir="auto">{c.kind}</td><td className="num">{c.languages.join(", ")}</td><td dir="auto">{c.strength}</td><td dir="auto">{c.seenFor.join(" · ")}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <h3>ביטויי חיפוש לכל עמוד</h3>
          {LOCALES.filter((l) => research.keywords[l]?.length).map((l) => (
            <details key={l}>
              <summary>{LOCALE_META[l].nativeName} ({research.keywords[l]!.length} עמודים)</summary>
              <div className="table-wrap"><table>
                <thead><tr><th scope="col">עמוד</th><th scope="col">ביטויים</th></tr></thead>
                <tbody>{research.keywords[l]!.map((k) => <tr key={k.slug}><th scope="row" className="num">{k.slug}</th><td lang={LOCALE_META[l].bcp47} dir={LOCALE_META[l].dir}>{k.phrases.join(" · ")}</td></tr>)}</tbody>
              </table></div>
            </details>
          ))}
        </>
      )}
      </Section>
    </AdminShell>
  );
}
