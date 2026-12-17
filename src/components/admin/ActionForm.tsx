"use client";

import { useState } from "react";

export interface Field {
  name: string;
  label: string;
  type?: "text" | "number" | "date" | "select" | "checkbox" | "hidden" | "url";
  options?: { value: string; label: string }[];
  value?: string | number | boolean;
  /** Multiplies a numeric input before sending (e.g. 100 for major-to-minor currency units). */
  scale?: number;
}

/**
 * Generic admin mutation form. Sensitive actions answer `reauth_required`; the form then asks
 * for the password and a fresh authenticator code and retries once.
 */
export function ActionForm({ action, fields, submit, compact = false }: { action: string; fields: Field[]; submit: string; compact?: boolean }) {
  const [values, setValues] = useState<Record<string, string | number | boolean>>(() => Object.fromEntries(fields.map((f) => [f.name, f.value ?? (f.type === "checkbox" ? false : "")])));
  const [status, setStatus] = useState<string | null>(null);
  const [needReauth, setNeedReauth] = useState(false);
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const id = (n: string) => `${action}-${n}-${String(fields[0]?.value ?? "")}`.replace(/[^a-z0-9-]/gi, "-");

  const build = () => {
    const input: Record<string, unknown> = {};
    for (const f of fields) {
      const v = values[f.name];
      if (f.type === "number") input[f.name] = Math.round(Number(v) * (f.scale ?? 1) * 1000) / 1000;
      else if (f.type === "checkbox") input[f.name] = Boolean(v);
      else if (v !== "") input[f.name] = v;
    }
    return input;
  };
  const run = async (): Promise<void> => {
    setStatus(null);
    const res = await fetch("/api/admin/action", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, input: build() }) });
    const j = (await res.json().catch(() => ({}))) as { error?: { code?: string; detail?: string } };
    if (res.ok) {
      setNeedReauth(false);
      setStatus("נשמר");
      window.setTimeout(() => window.location.reload(), 400);
    } else if (j.error?.code === "reauth_required") setNeedReauth(true);
    else setStatus(`שגיאה: ${j.error?.detail ?? j.error?.code ?? res.status}`);
  };
  const reauth = async () => {
    const res = await fetch("/api/admin/reauth", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ password, code }) });
    setPassword("");
    setCode("");
    if (res.ok) await run();
    else setStatus("האימות מחדש נכשל");
  };

  return (
    <form
      className={compact ? "row" : "card stack"}
      onSubmit={(e) => {
        e.preventDefault();
        void (needReauth ? reauth() : run());
      }}
      data-action={action}
    >
      {fields
        .filter((f) => f.type !== "hidden")
        .map((f) => (
          <div key={f.name} style={compact ? { flex: "1 1 9rem" } : undefined}>
            {f.type === "checkbox" ? (
              <label className="check">
                <input type="checkbox" checked={Boolean(values[f.name])} onChange={(e) => setValues({ ...values, [f.name]: e.target.checked })} />
                <span>{f.label}</span>
              </label>
            ) : (
              <>
                <label htmlFor={id(f.name)}>{f.label}</label>
                {f.type === "select" ? (
                  <select id={id(f.name)} value={String(values[f.name])} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })}>
                    {(f.options ?? []).map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input id={id(f.name)} type={f.type === "number" ? "number" : f.type === "date" ? "date" : "text"} step="any" dir={f.type === "text" ? undefined : "ltr"} value={String(values[f.name])} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} />
                )}
              </>
            )}
          </div>
        ))}
      {needReauth ? (
        <div className="notice notice--warn stack" style={{ flex: "1 1 100%" }} data-testid="reauth">
          <strong>פעולה רגישה: נדרש אימות מחדש</strong>
          <div>
            <label htmlFor={id("re-pass")}>סיסמה</label>
            <input id={id("re-pass")} type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="reauth-password" />
          </div>
          <div>
            <label htmlFor={id("re-code")}>קוד אימות (להשאיר ריק אם האימות הדו-שלבי כבוי)</label>
            <input id={id("re-code")} type="text" inputMode="numeric" dir="ltr" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} data-testid="reauth-code" />
          </div>
        </div>
      ) : null}
      <button className={`btn btn--small ${compact ? "" : "btn--primary"}`} type="submit" style={compact ? { alignSelf: "end" } : undefined}>
        {needReauth ? "אימות וביצוע" : submit}
      </button>
      {status ? (
        <span role="status" className="muted" data-testid="action-status">
          {status}
        </span>
      ) : null}
    </form>
  );
}
