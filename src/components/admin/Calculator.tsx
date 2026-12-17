"use client";

import { useMemo, useState } from "react";
import { ILLUSTRATIVE_DEFAULTS, SCENARIO_CALLS_PER_DAY, calculate, type CalculatorInput } from "@/payments/calculator";

const LINE_HE: Record<string, string> = { hosting: "אירוח", database: "מסד נתונים", cache: "מטמון", monitoring: "ניטור", staffing: "כוח אדם", moderation: "בקרה", legal: "משפטי", clinical: "קליני", insurance: "ביטוח", support: "תמיכה" };
const fmt = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 0 })}`;

/** Editable planning calculator. Every figure is an assumption typed by the user; nothing here is a measurement. */
export function Calculator() {
  const [input, setInput] = useState<CalculatorInput>(ILLUSTRATIVE_DEFAULTS);
  const result = useMemo(() => calculate(input), [input]);
  const num = (label: string, value: number, on: (v: number) => void, step = 1) => (
    <div style={{ flex: "1 1 9rem" }}>
      <label>
        {label}
        <input type="number" min={0} step={step} dir="ltr" value={value} onChange={(e) => on(Number(e.target.value))} />
      </label>
    </div>
  );
  const lines = (key: "fixedMonthlyUsd" | "variableMonthlyUsd") =>
    input[key].map((l, i) => (
      <tr key={l.label}>
        <th scope="row">{LINE_HE[l.label] ?? l.label}</th>
        {(["lowUsd", "highUsd"] as const).map((k) => (
          <td key={k}>
            <input type="number" min={0} dir="ltr" aria-label={`${LINE_HE[l.label] ?? l.label} ${k === "lowUsd" ? "נמוך" : "גבוה"}`} value={l[k]} onChange={(e) => setInput({ ...input, [key]: input[key].map((x, j) => (j === i ? { ...x, [k]: Number(e.target.value) } : x)) })} style={{ minHeight: "2.5rem" }} />
          </td>
        ))}
      </tr>
    ));
  return (
    <section className="card stack" aria-labelledby="calc-h" data-testid="calculator">
      <h2 id="calc-h">מחשבון תכנון עלויות</h2>
      <div className="notice notice--warn">הנחות תכנון להמחשה בלבד: 15 דקות לשיחה, 30 יום, 0.02–0.08 דולר לדקה. אלה אינם מחירי ספק, אינם מדידות ואינם אישור להוצאה.</div>
      <div className="row">
        {num("שיחות ביום", input.callsPerDay, (v) => setInput({ ...input, callsPerDay: v }))}
        {num("דקות ממוצעות לשיחה", input.avgMinutes, (v) => setInput({ ...input, avgMinutes: v }))}
        {num("ימים", input.days, (v) => setInput({ ...input, days: v }))}
        {num("עלות AI לדקה, נמוך ($)", input.aiCostPerMinuteLowUsd, (v) => setInput({ ...input, aiCostPerMinuteLowUsd: v }), 0.01)}
        {num("עלות AI לדקה, גבוה ($)", input.aiCostPerMinuteHighUsd, (v) => setInput({ ...input, aiCostPerMinuteHighUsd: v }), 0.01)}
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th scope="col">שורת הוצאה חודשית ($)</th><th scope="col">נמוך</th><th scope="col">גבוה</th></tr></thead>
          <tbody>{lines("fixedMonthlyUsd")}{lines("variableMonthlyUsd")}</tbody>
        </table>
      </div>
      <p data-testid="calc-result">
        <strong className="num">{result.minutes.toLocaleString("en-US")}</strong> דקות · AI: <strong className="num">{fmt(result.aiLowUsd)}–{fmt(result.aiHighUsd)}</strong> · סך הכול: <strong className="num">{fmt(result.totalLowUsd)}–{fmt(result.totalHighUsd)}</strong> · לשיחה: <span className="num">${result.costPerCallLowUsd}–${result.costPerCallHighUsd}</span>
      </p>
      <div className="table-wrap">
        <table data-testid="calc-scenarios">
          <thead><tr><th scope="col">שיחות ביום</th><th scope="col">דקות</th><th scope="col">AI נמוך</th><th scope="col">AI גבוה</th><th scope="col">סך הכול נמוך</th><th scope="col">סך הכול גבוה</th></tr></thead>
          <tbody>
            {SCENARIO_CALLS_PER_DAY.map((n) => {
              const r = calculate({ ...input, callsPerDay: n });
              return (<tr key={n}><th scope="row" className="num">{n.toLocaleString("en-US")}</th><td className="num">{r.minutes.toLocaleString("en-US")}</td><td className="num">{fmt(r.aiLowUsd)}</td><td className="num">{fmt(r.aiHighUsd)}</td><td className="num">{fmt(r.totalLowUsd)}</td><td className="num">{fmt(r.totalHighUsd)}</td></tr>);
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
