import { can } from "@/admin/auth";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdminPage } from "@/admin/guard";
import { trafficReport, type TrafficReport } from "@/reporting/traffic";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { TrafficChart } from "@/components/admin/TrafficChart";
import { localeRows, pageRows, sourceRows } from "@/components/admin/traffic-rows";
import { BarTable, Delta, Empty, Section, Tile, TileNote, fmt } from "@/components/admin/ui";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "תנועה ומבקרים", robots: { index: false, follow: false } };

const PERIODS = [7, 30, 90] as const;
const PERIOD_LABEL: Record<number, string> = { 7: "7 ימים", 30: "30 יום", 90: "90 יום" };
const TITLE = "תנועה ומבקרים";

export default async function TrafficPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  if (forbidden) return <AdminShell identity={identity} title={TITLE} forbidden>{null}</AdminShell>;
  const requested = Number((await searchParams).days);
  const days = (PERIODS as readonly number[]).includes(requested) ? requested : 30;
  let report: TrafficReport | null = null;
  try {
    report = await trafficReport(days);
  } catch {
    report = null;
  }
  const versus = `לעומת ${days} הימים שקדמו`;
  const perVisitor = report && report.totals.visitors > 0 ? (report.totals.views / report.totals.visitors).toFixed(1) : null;
  return (
    <AdminShell identity={identity} title={TITLE} lead="כמה אנשים נכנסו לאתר, אילו עמודים הם פתחו ומאיפה הם הגיעו. האתר סופר את זה בעצמו, בלי עוגיות ובלי קוד מעקב חיצוני.">
      <nav className="row adm-seg" aria-label="תקופה">
        <span className="adm-seg__label">תקופה:</span>
        {PERIODS.map((p) => (
          <Link key={p} className={`btn btn--small ${p === days ? "btn--primary" : ""}`} href={`/admin/traffic?days=${p}`} aria-current={p === days ? "page" : undefined} data-days={p}>
            {PERIOD_LABEL[p]}
          </Link>
        ))}
      </nav>
      {!report ? (
        <div className="notice notice--warn" role="alert" data-testid="traffic-error">נתוני התנועה אינם זמינים כרגע. ייתכן שמסד הנתונים אינו זמין.</div>
      ) : (
        <>
          <div className="adm-tiles" data-testid="traffic-totals">
            <Tile label={`מבקרים ב-${days} הימים האחרונים`} value={<span className="num" data-testid="traffic-total-visitors">{fmt(report.totals.visitors)}</span>}>
              <Delta current={report.totals.visitors} previous={report.previous.visitors} versus={versus} />
            </Tile>
            <Tile label={`צפיות בעמודים ב-${days} הימים האחרונים`} value={<span className="num" data-testid="traffic-total-views">{fmt(report.totals.views)}</span>}>
              <Delta current={report.totals.views} previous={report.previous.views} versus={versus} />
            </Tile>
            <Tile label="מבקרים היום" value={<span className="num">{fmt(report.today.visitors)}</span>}>
              <TileNote><span className="num">{fmt(report.today.views)}</span> צפיות בעמודים היום</TileNote>
            </Tile>
            <Tile label="עמודים למבקר, בממוצע" value={perVisitor ? <span className="num">{perVisitor}</span> : "אין עדיין נתונים"} small={!perVisitor}>
              <TileNote>כמה עמודים פותח מבקר ביום אחד</TileNote>
            </Tile>
          </div>
          {report.totals.views === 0 ? (
            <Section title="אין עדיין נתונים לתקופה הזאת">
              <Empty testId="traffic-empty">עוד לא נספרה כניסה לאתר ב-{days} הימים האחרונים. המספרים, התרשים והטבלאות יופיעו כאן אחרי הכניסות הראשונות. רובוטים וסורקים אוטומטיים אינם נספרים.</Empty>
            </Section>
          ) : (
            <>
              <Section title="מבקרים וצפיות לפי יום" hint="כל נקודה היא יום אחד. מעבר עם העכבר או נגיעה ביום מציגים את המספרים שלו.">
                <TrafficChart series={report.series} testId="traffic-chart" />
              </Section>
              <div className="adm-cols">
                <Section title="מאיפה מגיעים" hint="המקור של כל כניסה לאתר. הפס מציג את מספר המבקרים ביחס למקור המוביל.">
                  {report.bySource.length === 0 ? <Empty>אין עדיין נתונים.</Empty> : <BarTable rows={sourceRows(report)} nameHeader="מקור" measure="visitors" testId="traffic-sources" />}
                </Section>
                <Section title="העמודים הנצפים" hint="הפס מציג את מספר הצפיות ביחס לעמוד המוביל. מסכי השיחה נספרים יחד, בלי שום פרט על השיחה.">
                  {report.byPage.length === 0 ? <Empty>אין עדיין נתונים.</Empty> : <BarTable rows={pageRows(report)} nameHeader="עמוד" measure="views" testId="traffic-pages" />}
                </Section>
              </div>
              <Section title="שפות" hint="באיזו שפה הוצג האתר למבקרים.">
                {report.byLocale.length === 0 ? <Empty>אין עדיין נתונים.</Empty> : <BarTable rows={localeRows(report)} nameHeader="שפה" measure="visitors" testId="traffic-locales" />}
              </Section>
            </>
          )}
        </>
      )}
      <aside className="adm-explain" aria-labelledby="traffic-how" data-testid="traffic-explain">
        <h2 id="traffic-how">איך סופרים, ומה לא נספר כאן</h2>
        <ul>
          <li><strong>האתר סופר בעצמו.</strong> אין עוגיות, אין קוד מעקב של חברה חיצונית, ולא נשמר מזהה קבוע של אדם. כדי לא לספור אותו מבקר פעמיים באותו יום נשמר סימון מוצפן, והוא נמחק אחרי יממה.</li>
          <li><strong>מבקר נספר פעם אחת ביום.</strong> מי שחוזר למחרת נספר שוב, ולכן סכום של כמה ימים אינו מספר האנשים השונים.</li>
          <li><strong>צפייה בעמוד</strong> נספרת רק כשאדם הגיב לעמוד: נגע, גלל, לחץ, הקליד או הזיז עכבר. כך לא נספרים סורקים של מנועי חיפוש ושל עוזרי בינה מלאכותית, שפותחים עמודים בלי לגעת בהם, וגם לא דפדפן שמופעל אוטומטית. מי שפתח עמוד ויצא בלי לגעת בו לא נספר.</li>
          <li><strong>הביקורים שלך לא נספרים.</strong> דפדפן שנכנס לפאנל הניהול לא נספר שנה שלמה, גם אחרי יציאה.</li>
          <li><strong>כניסה ישירה</strong> היא הקלדה של הכתובת, סימנייה, או אפליקציה שאינה מוסרת מאיפה הגיעו.</li>
          <li>
            <strong>חשיפות וקליקים במנועי חיפוש</strong> (כמה פעמים האתר הוצג בתוצאות של גוגל או בינג, וכמה לחצו עליו) הם נתון שאתר אינו יכול לספור בעצמו. הם מופיעים רק אצל מנועי החיפוש:{" "}
            <a href="https://search.google.com/search-console" rel="noopener noreferrer external">Google Search Console</a> ו-<a href="https://www.bing.com/webmasters" rel="noopener noreferrer external">Bing Webmaster Tools</a>.
          </li>
        </ul>
      </aside>
      {can(identity.role, "manage_flags") ? (
        <Section title="איפוס הספירה" hint="מוחק את כל הספירות עד היום שנבחר, כולל. שימושי אחרי שינוי באופן הספירה. אי אפשר לשחזר.">
          <ActionForm action="traffic.reset" submit="איפוס הספירות עד התאריך" fields={[{ name: "before", label: "עד תאריך (כולל)", type: "date", value: new Date().toISOString().slice(0, 10) }, { name: "confirm", label: "", type: "hidden", value: true }]} />
        </Section>
      ) : null}
    </AdminShell>
  );
}
