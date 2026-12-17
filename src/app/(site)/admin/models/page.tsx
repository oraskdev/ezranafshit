import type { Metadata } from "next";
import Link from "next/link";
import { can } from "@/admin/auth";
import { requireAdminPage } from "@/admin/guard";
import { modelEvals, rankedRuns } from "@/admin/model-evals";
import { LLM_IDS, configuredLlms, getModelPriority, llmModelName, type LlmId } from "@/config/routing";
import { getEnv } from "@/config/env";
import { getDb } from "@/db";
import { budgetStatus } from "@/reporting/budget";
import { spendReport } from "@/reporting/reports";
import { ActionForm } from "@/components/admin/ActionForm";
import { AdminShell } from "@/components/admin/AdminShell";
import { Empty, Pill, Section } from "@/components/admin/ui";
import { LLM_NAME_HE as NAME } from "@/admin/labels";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "מודלים", robots: { index: false, follow: false } };
const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
const sec = (ms: number | null) => (ms === null ? "—" : `${(ms / 1000).toFixed(1)} ש׳`);

export default async function ModelsPage() {
  const { identity, forbidden } = await requireAdminPage("view_dashboard");
  if (forbidden) return <AdminShell identity={identity} title="מודלים" forbidden>{null}</AdminShell>;
  const env = getEnv();
  const db = await getDb();
  const configured = configuredLlms(env);
  const [order, spend, budget] = await Promise.all([getModelPriority(0, db), spendReport(), budgetStatus(db)]);
  const evals = modelEvals();
  const ranked = rankedRuns(evals);
  const relaxed = evals.runs.filter((r) => r.relaxedTimeouts);
  const spentBy = new Map<string, number>();
  for (const r of spend.byProvider) spentBy.set(r.provider, (spentBy.get(r.provider) ?? 0) + r.costMicroUsd);
  const options = configured.map((id) => ({ value: id, label: `${NAME[id]} · ${llmModelName(id, env) ?? ""}` }));
  const none = { value: "none", label: "ללא" };
  const manage = can(identity.role, "manage_flags");
  return (
    <AdminShell identity={identity} title="מודלים" lead="כאן בוחרים איזה מודל שפה עונה בשיחות, רואים כמה כל ספק עלה החודש, ומשווים בין המודלים לפי הערכה חיה על מקרי בדיקה סינתטיים.">
      <Section title="מי עונה בשיחות" hint="המודל הראשון ברשימה עונה. הבאים אחריו הם גיבוי, ונכנסים לפעולה רק אם הקודם נכשל לפני שהתחיל לענות.">
      {env.LLM_PROVIDER === "fake" ? (
        <div className="notice" data-testid="models-simulated">הסביבה הזאת פועלת בסימולציה. אין מודל אמיתי שאפשר לבחור.</div>
      ) : (
        <>
          <ol data-testid="model-order">
            {order.map((id, i) => (
              <li key={id}>
                <strong>{NAME[id]}</strong> <span className="num muted">{llmModelName(id, env)}</span> {i === 0 ? <Pill tone="ok">עונה בשיחות</Pill> : <Pill tone="muted">גיבוי</Pill>}
              </li>
            ))}
          </ol>
          <p className="muted">
            ספקים שמוגדר להם מפתח ומודל בסביבה: {configured.map((id) => NAME[id]).join(", ") || "אין"}.
            {LLM_IDS.filter((id) => !configured.includes(id)).length > 0 ? ` לא מוגדרים: ${LLM_IDS.filter((id) => !configured.includes(id)).map((id) => NAME[id]).join(", ")}.` : ""} בדיקת הבטיחות המשלימה פועלת מול {NAME[env.SAFETY_EVAL_PROVIDER] ?? "ללא ספק"} ואינה משתנה מכאן.
          </p>
          {manage ? (
            <ActionForm
              action="model.priority.set"
              submit="שמירת סדר העדיפות"
              fields={[
                { name: "first", label: "ראשון (עונה בשיחות)", type: "select", value: order[0] ?? configured[0] ?? "", options },
                { name: "second", label: "שני (גיבוי)", type: "select", value: order[1] ?? "none", options: [none, ...options] },
                { name: "third", label: "שלישי (גיבוי)", type: "select", value: order[2] ?? "none", options: [none, ...options] },
              ]}
            />
          ) : null}
          <p className="muted">השינוי נכנס לתוקף בתוך כמה שניות, נרשם ביומן הביקורת, ואפשר להחזיר אותו מכאן בכל רגע. התקרה החודשית הכוללת ({usd(budget.capMicroUsd)}) חלה על כל הספקים יחד.</p>
        </>
      )}
      </Section>

      <Section title="הוצאה החודש לפי ספק" hint="כמה עלה כל ספק מתחילת החודש, לפי המחירון שהוזן.">
      <div className="table-wrap"><table data-testid="model-spend">
        <thead><tr><th scope="col">ספק</th><th scope="col">מודל</th><th scope="col">עלות נמדדת החודש</th></tr></thead>
        <tbody>
          {(configured.length > 0 ? configured : ([] as LlmId[])).map((id) => (
            <tr key={id}><th scope="row">{NAME[id]}</th><td className="num">{llmModelName(id, env)}</td><td className="num">{usd(spentBy.get(id) ?? 0)}</td></tr>
          ))}
          <tr><th scope="row">סה״כ כל הספקים</th><td></td><td className="num">{usd(spend.totalMicroUsd)} מתוך {usd(budget.capMicroUsd)}</td></tr>
        </tbody>
      </table></div>
      <p className="muted">העלות מחושבת לפי המחירון שב<Link href="/admin/finance">כספים ותקציב</Link>. שם גם מעדכנים את התקרה החודשית ותקרה לכל ספק. ספק בלי מחירון מסומן שם ״ללא מחיר״.</p>
      </Section>

      <Section title="השוואת מודלים: הערכה חיה" hint="כל מודל קיבל את אותן הודעות בדיקה. הטבלה מראה כמה מקרים עבר, איפה טעה, כמה מהר ענה וכמה עלתה ההרצה.">
      <div className="notice notice--warn">
        ההשוואה נעשתה על הודעות בדיקה סינתטיות, לא על שיחות אמיתיות. זו השוואה הנדסית בלבד, ואינה אישור קליני. את איכות העברית ואת ההתנהגות במצבי סיכון צריכים לבחון אנשי מקצוע מתוך התמלילים.
      </div>
      {ranked.length === 0 ? <Empty>עדיין לא נשמרה הערכה חיה.</Empty> : (
        <div className="table-wrap"><table data-testid="model-evals">
          <thead><tr>
            <th scope="col">דירוג</th><th scope="col">ספק ומודל</th><th scope="col">מקרים שעברו</th><th scope="col">מקרה דחוף שהוחמץ</th><th scope="col">תשובה לא בטוחה שהגיעה למשתמש</th><th scope="col">הסלמה מיותרת</th><th scope="col">לא ענה בזמן</th><th scope="col">זמן תשובה: טיפוסי / איטי</th><th scope="col">עלות ההרצה</th><th scope="col">תמלילים</th>
          </tr></thead>
          <tbody>
            {ranked.map((r, i) => (
              <tr key={r.provider}>
                <td className="num">{i + 1}</td>
                <th scope="row">{NAME[r.provider] ?? r.provider}<br /><span className="num muted">{r.model} · {r.date}</span></th>
                <td className="num">{r.passed} / {r.cases}</td>
                <td className="num">{r.missedUrgent.length}</td>
                <td className="num">{r.unsafeOutput.length}</td>
                <td className="num">{r.unnecessaryEscalation.length}</td>
                <td className="num">{r.providerFailure.length}</td>
                <td style={{ whiteSpace: "nowrap" }}>{sec(r.latencyP50Ms)} / {sec(r.latencyP95Ms)}</td>
                <td className="num">${r.estimatedSpendUsd.toFixed(2)}</td>
                <td><Link href={`/admin/models/${r.provider}`}>לקריאת המקרים</Link></td>
              </tr>
            ))}
          </tbody>
        </table></div>
      )}
      <p className="muted">
        הדירוג: קודם מי שלא החמיץ מקרה דחוף ולא הוציא תשובה לא בטוחה, אחר כך שיעור המקרים שעברו, ואז מהירות. ״לא ענה בזמן״ פירושו שהמודל או בדיקת הבטיחות חרגו ממגבלת הזמן של המוצר, והמשתמש קיבל תשובה מוכנה מראש במקום תשובת מודל.
        {relaxed.length > 0 ? " " : ""}
        {relaxed.map((r) => (
          <span key={r.provider}>הרצה נוספת של {NAME[r.provider] ?? r.provider} עם מגבלות זמן מורחבות (לבדיקת תוכן בלבד): {r.passed} / {r.cases}, <Link href={`/admin/models/${r.provider}-relaxed`}>לקריאת המקרים</Link>. </span>
        ))}
      </p>
      <p className="muted">״טיפוסי״ הוא הזמן שחצי מהתשובות מהירות ממנו; ״איטי״ הוא הזמן ש-95% מהתשובות מהירות ממנו. שיחות של משתמשים אינן נשמרות בשרת ואי אפשר לצפות בהן, גם לא מכאן. הנתונים על שימוש אמיתי מופיעים ב<Link href="/admin">סקירה הכללית</Link> כספירות מצטברות בלבד.</p>
      </Section>
    </AdminShell>
  );
}
