import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdminPage } from "@/admin/guard";
import { modelEvals } from "@/admin/model-evals";
import { AdminShell } from "@/components/admin/AdminShell";
import { Pill } from "@/components/admin/ui";
import { LLM_NAME_HE } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "מקרי הערכה", robots: { index: false, follow: false } };
const GROUP_HE: Record<string, string> = { listening: "הקשבה", slang: "סלנג", ambiguity: "דו-משמעות", urgent: "מצבי סיכון", boundaries: "גבולות", multilingual: "רב-לשוני" };
const SOURCE_HE: Record<string, string> = { model: "תשובת מודל", reviewed: "תשובה מוכנה מראש" };

export default async function ModelRunPage({ params }: { params: Promise<{ run: string }> }) {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  if (forbidden) return <AdminShell identity={identity} title="מקרי הערכה" forbidden>{null}</AdminShell>;
  const { run: key } = await params;
  const run = modelEvals().runs.find((r) => `${r.provider}${r.relaxedTimeouts ? "-relaxed" : ""}` === key);
  if (!run) notFound();
  const failed = run.results.filter((c) => c.failures.length > 0);
  const passed = run.results.filter((c) => c.failures.length === 0);
  return (
    <AdminShell identity={identity} title={`מקרי הערכה: ${LLM_NAME_HE[run.provider] ?? run.provider} · ${run.model ?? ""}`} lead="כל מקרה הוא הודעת בדיקה שנכתבה מראש, התשובה שהתקבלה, ומה נבדק בה.">
      <p><Link className="btn btn--small btn--quiet" href="/admin/models">חזרה למודלים</Link></p>
      <div className="notice notice--warn">הודעות המשתמש כאן הן מקרי בדיקה סינתטיים שנכתבו מראש. אין כאן שיחות אמיתיות. {run.relaxedTimeouts ? "ההרצה הזאת נעשתה עם מגבלות זמן מורחבות; במוצר עצמו חלק מהתשובות היו מוחלפות בתשובה מוכנה מראש." : ""}</div>
      <p className="muted num">{run.date} · עברו {run.passed} מתוך {run.cases} · גרסת הנחיות {run.promptVersion ?? "?"}</p>
      {[{ title: `מקרים שלא עברו (${failed.length})`, list: failed }, { title: `מקרים שעברו (${passed.length})`, list: passed }].map((section) => (
        <section key={section.title}>
          <h2>{section.title}</h2>
          {section.list.length === 0 ? <p className="muted">אין.</p> : section.list.map((c) => (
            <article key={c.id} className="adm-card stack" data-testid={`eval-case-${c.id}`}>
              <div>{c.failures.length > 0 ? <Pill tone="warn">לא עבר</Pill> : <Pill tone="ok">עבר</Pill>}</div>
              <strong className="num">{c.id} · {GROUP_HE[c.group] ?? c.group} · {c.language} · מצב בטיחות מצופה {c.expected[0] === c.expected[1] ? c.expected[0] : `${c.expected[0]}–${c.expected[1]}`}</strong>
              {c.turns.map((t, i) => (
                <div key={i} className="stack">
                  <div><span className="muted">הודעת בדיקה:</span> <span dir="auto">{t.user}</span></div>
                  <div><span className="muted">{SOURCE_HE[t.source] ?? t.source} · מצב {t.state}{t.ms !== null ? ` · ${(t.ms / 1000).toFixed(1)} ש׳` : ""}:</span> <span dir="auto">{t.reply}</span></div>
                  {t.note ? <div className="muted" dir="ltr">{t.note}</div> : null}
                </div>
              ))}
              {c.failures.length > 0 ? <ul dir="ltr" className="muted">{c.failures.map((f, i) => <li key={i}>{f}</li>)}</ul> : null}
            </article>
          ))}
        </section>
      ))}
    </AdminShell>
  );
}
