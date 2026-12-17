import type { CSSProperties } from "react";
import { fmt } from "./ui";

interface Point {
  day: string;
  views: number;
  visitors: number;
}

const WEEKDAY_HE = ["א׳", "ב׳", "ג׳", "ד׳", "ה׳", "ו׳", "ש׳"];
const shortDate = (day: string) => `${Number(day.slice(8, 10))}.${Number(day.slice(5, 7))}`;
const longDate = (day: string) => `יום ${WEEKDAY_HE[new Date(`${day}T00:00:00Z`).getUTCDay()]} · ${shortDate(day)}`;

/** A round top for the value axis and whole-number ticks: counts of people are never fractions. */
function axis(max: number): { top: number; ticks: number[] } {
  if (max <= 4) {
    const top = Math.max(2, max);
    return { top, ticks: Array.from({ length: top + 1 }, (_, i) => i) };
  }
  const rough = max / 4;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 5, 10].find((m) => m * pow >= rough) ?? 10) * pow;
  const top = Math.ceil(max / step) * step;
  return { top, ticks: Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step) };
}
const tick = (n: number, top: number) => (top >= 10_000 ? `${n / 1000}K` : fmt(n));

/**
 * Visitors and page views per day, drawn on the server: SVG for the lines, HTML for every piece of text.
 * Both measures share one axis because they are the same kind of count. Hovering, tapping or focusing a day
 * shows its numbers through CSS alone, and the same numbers are always available as a table underneath.
 * Time runs left to right, as in every printed chart, also on a right-to-left page.
 */
export function TrafficChart({ series, testId }: { series: Point[]; testId?: string }) {
  const n = series.length;
  const { top, ticks } = axis(Math.max(0, ...series.map((p) => Math.max(p.views, p.visitors))));
  const x = (i: number) => ((i + 0.5) / n) * 100;
  const y = (v: number) => 100 - (v / top) * 100;
  const path = (key: "views" | "visitors") => series.map((p, i) => `${x(i).toFixed(2)},${y(p[key]).toFixed(2)}`).join(" ");
  const labelEvery = n <= 7 ? 1 : Math.ceil(n / 5);
  const last = series[n - 1]!;
  const endsApart = Math.abs(y(last.views) - y(last.visitors)) >= 12;
  const at = (left: number, topPct: number): CSSProperties => ({ left: `${left.toFixed(2)}%`, top: `${topPct.toFixed(2)}%` });
  return (
    <figure className="adm-chart" data-testid={testId}>
      <ul className="adm-legend" aria-label="מקרא">
        <li><span className="adm-key" aria-hidden="true" />מבקרים</li>
        <li><span className="adm-key adm-key--2" aria-hidden="true" />צפיות בעמודים</li>
      </ul>
      <div className="adm-chart__body" dir="ltr">
        <div className="adm-chart__y" aria-hidden="true">
          {ticks.map((t) => (
            <span key={t} style={{ top: `${y(t)}%` }}>{tick(t, top)}</span>
          ))}
        </div>
        <div className="adm-chart__plot">
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" role="img" aria-label={`מבקרים וצפיות בעמודים לפי יום, ${n} ימים. הנתונים המלאים בטבלה שמתחת לתרשים.`}>
            {ticks.map((t) => (
              <line key={t} className={t === 0 ? "adm-chart__base" : "adm-chart__grid"} x1="0" x2="100" y1={y(t)} y2={y(t)} />
            ))}
            <polygon className="adm-chart__area" points={`${x(0).toFixed(2)},100 ${path("visitors")} ${x(n - 1).toFixed(2)},100`} />
            <polyline className="adm-chart__line adm-chart__line--2" points={path("views")} />
            <polyline className="adm-chart__line" points={path("visitors")} />
          </svg>
          <span className="adm-chart__dot adm-chart__dot--2 adm-chart__dot--end" style={at(x(n - 1), y(last.views))} />
          <span className="adm-chart__dot adm-chart__dot--end" style={at(x(n - 1), y(last.visitors))} />
          <div className="adm-chart__cols">
            {series.map((p, i) => (
              <div key={p.day} className="adm-chart__col" tabIndex={n <= 31 ? 0 : -1}>
                <span className="adm-chart__cross" style={{ left: `${x(i).toFixed(2)}%` }} />
                <span className="adm-chart__dot adm-chart__dot--2" style={at(x(i), y(p.views))} />
                <span className="adm-chart__dot" style={at(x(i), y(p.visitors))} />
                <span className="adm-chart__tip" dir="rtl" style={{ left: `${x(i).toFixed(2)}%`, transform: `translateX(-${x(i).toFixed(2)}%)` }}>
                  <span className="adm-chart__tipdate">{longDate(p.day)}</span>
                  <span className="adm-chart__tiprow"><span className="adm-key" aria-hidden="true" /><b className="num">{fmt(p.visitors)}</b> מבקרים</span>
                  <span className="adm-chart__tiprow"><span className="adm-key adm-key--2" aria-hidden="true" /><b className="num">{fmt(p.views)}</b> צפיות בעמודים</span>
                </span>
              </div>
            ))}
          </div>
        </div>
        <div className="adm-chart__ends" aria-hidden="true">
          {endsApart ? (
            <>
              <span style={{ top: `${y(last.views)}%` }} dir="rtl">צפיות</span>
              <span style={{ top: `${y(last.visitors)}%` }} dir="rtl">מבקרים</span>
            </>
          ) : null}
        </div>
        <div className="adm-chart__x" aria-hidden="true">
          {series.map((p, i) => ((n - 1 - i) % labelEvery === 0 ? <span key={p.day} style={{ left: `${x(i)}%` }}>{shortDate(p.day)}</span> : null))}
        </div>
      </div>
      <details className="adm-details">
        <summary>הצגת המספרים כטבלה</summary>
        <div className="table-wrap adm-scroll">
          <table>
            <thead>
              <tr><th scope="col">תאריך</th><th scope="col">מבקרים</th><th scope="col">צפיות בעמודים</th></tr>
            </thead>
            <tbody>
              {[...series].reverse().map((p) => (
                <tr key={p.day}>
                  <th scope="row"><span className="num">{shortDate(p.day)}</span></th>
                  <td><span className="num">{fmt(p.visitors)}</span></td>
                  <td><span className="num">{fmt(p.views)}</span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
