import type { ReactNode } from "react";
import type { StatusLabel, Tone } from "@/admin/labels";

/** Shared building blocks of the admin console. Server-rendered, no client code. */
export const fmt = (n: number) => n.toLocaleString("en-US");

/** A titled card: one topic per card, with an optional sentence that says what the reader is looking at. */
export function Section({ title, hint, aside, id, children }: { title: string; hint?: ReactNode; aside?: ReactNode; id?: string; children: ReactNode }) {
  return (
    <section className="adm-card" id={id}>
      <header className="adm-card__head">
        <div>
          <h2>{title}</h2>
          {hint ? <p className="adm-card__hint">{hint}</p> : null}
        </div>
        {aside ? <div className="adm-card__aside">{aside}</div> : null}
      </header>
      {children}
    </section>
  );
}

/** A state shown as a word inside a tinted pill. The word carries the meaning; colour and marker shape only support it. */
export function Pill({ tone = "muted", children, testId }: { tone?: Tone; children: ReactNode; testId?: string }) {
  return (
    <span className={`adm-pill adm-pill--${tone}`} data-testid={testId}>
      {children}
    </span>
  );
}
export function StatusPill({ status, testId }: { status: StatusLabel; testId?: string }) {
  return (
    <Pill tone={status.tone} testId={testId}>
      {status.label}
    </Pill>
  );
}

/** One headline number with its label on top and plain-language context below. */
export function Tile({ label, value, small = false, children, testId }: { label: string; value: ReactNode; small?: boolean; children?: ReactNode; testId?: string }) {
  return (
    <div className="adm-tile" data-testid={testId}>
      <span className="adm-tile__label">{label}</span>
      <span className={`adm-tile__value ${small ? "adm-tile__value--small" : ""}`}>{value}</span>
      {children}
    </div>
  );
}
export function TileNote({ children }: { children: ReactNode }) {
  return <span className="adm-tile__note">{children}</span>;
}

/** Change against the period before. Shown only when there is something to compare with. */
export function Delta({ current, previous, versus }: { current: number; previous: number; versus: string }) {
  if (previous <= 0) return <span className="adm-tile__note">אין עדיין נתונים להשוואה</span>;
  const pct = Math.round(((current - previous) / previous) * 100);
  const dir = pct > 0 ? "up" : pct < 0 ? "down" : "flat";
  return (
    <span className={`adm-delta adm-delta--${dir}`}>
      {dir === "flat" ? null : (
        <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" focusable="false">
          <path d={dir === "up" ? "M6 2l4.5 7h-9z" : "M6 10l4.5-7h-9z"} fill="currentColor" />
        </svg>
      )}
      <span>
        {dir === "flat" ? "ללא שינוי" : <span className="num">{`${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`}</span>} {versus}
      </span>
    </span>
  );
}

/** A single ratio against its limit. */
export function Meter({ pct, label, tone = "normal" }: { pct: number; label: string; tone?: "normal" | "warn" }) {
  const v = Math.max(0, Math.min(100, Math.round(pct)));
  return (
    <span className={`adm-meter ${tone === "warn" ? "adm-meter--warn" : ""}`} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label}>
      <span style={{ inlineSize: `${v}%` }} />
    </span>
  );
}

export interface BarRow {
  key: string;
  name: ReactNode;
  visitors: number;
  views: number;
}
/**
 * Ranked rows with one thin bar each, drawn under the name so the list also fits a phone.
 * The bar shows one measure (visitors or page views); both numbers stay readable in their own columns.
 */
export function BarTable({ rows, nameHeader, measure, testId, limit }: { rows: BarRow[]; nameHeader: string; measure: "visitors" | "views"; testId?: string; limit?: number }) {
  const shown = limit ? rows.slice(0, limit) : rows;
  const max = Math.max(1, ...shown.map((r) => r[measure]));
  return (
    <div className="table-wrap adm-bars-wrap">
      <table className="adm-bars" data-testid={testId}>
        <thead>
          <tr>
            <th scope="col">{nameHeader}</th>
            <th scope="col" className="adm-bars__n">מבקרים</th>
            <th scope="col" className="adm-bars__n">צפיות</th>
          </tr>
        </thead>
        <tbody>
          {shown.map((r) => (
            <tr key={r.key}>
              <th scope="row">
                <span className="adm-bars__name">{r.name}</span>
                <span className={`adm-bar ${measure === "views" ? "adm-bar--2" : ""}`} aria-hidden="true">
                  <span style={{ inlineSize: r[measure] > 0 ? `max(2px, ${((r[measure] / max) * 100).toFixed(1)}%)` : "0" }} />
                </span>
              </th>
              <td className="adm-bars__n"><span className="num">{fmt(r.visitors)}</span></td>
              <td className="adm-bars__n"><span className="num">{fmt(r.views)}</span></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Says plainly that there is nothing to show yet. */
export function Empty({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p className="adm-empty" data-testid={testId}>
      {children}
    </p>
  );
}
