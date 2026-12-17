"use client";

import { useState } from "react";
import { newId } from "@/voice/client";
import { useI18n } from "./I18nProvider";

export function DonateClient({ sandbox }: { sandbox: boolean }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<"one_time" | "recurring">("one_time");
  const [amount, setAmount] = useState(50);
  const [currency, setCurrency] = useState("ILS");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [key] = useState(() => newId() + newId());
  const go = async () => {
    setBusy(true);
    setError(false);
    try {
      const res = await fetch("/api/donate/checkout", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, amountMinor: Math.round(amount * 100), currency, idempotencyKey: key }) });
      const j = (await res.json()) as { checkoutUrl?: string };
      if (res.ok && j.checkoutUrl) window.location.assign(j.checkoutUrl);
      else setError(true);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      className="card stack"
      onSubmit={(e) => {
        e.preventDefault();
        void go();
      }}
    >
      {sandbox ? <div className="notice notice--warn">{t("donate.sandbox")}</div> : null}
      <div className="row" role="radiogroup" aria-label={t("donate.title")}>
        {(["one_time", "recurring"] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={kind === k} className={`btn btn--small ${kind === k ? "btn--primary" : ""}`} onClick={() => setKind(k)}>
            {k === "one_time" ? t("donate.oneTime") : t("donate.recurring")}
          </button>
        ))}
      </div>
      <div className="row">
        <div style={{ flex: "2 1 8rem" }}>
          <label htmlFor="d-amount">{t("donate.amount")}</label>
          <input id="d-amount" type="number" min={5} max={50000} step={1} value={amount} onChange={(e) => setAmount(Number(e.target.value))} dir="ltr" data-testid="donate-amount" />
        </div>
        <div style={{ flex: "1 1 6rem" }}>
          <label htmlFor="d-cur">{t("donate.currency")}</label>
          <select id="d-cur" value={currency} onChange={(e) => setCurrency(e.target.value)}>
            <option>ILS</option>
            <option>USD</option>
            <option>EUR</option>
          </select>
        </div>
      </div>
      <button className="btn btn--primary" type="submit" disabled={busy || !(amount >= 5)} data-testid="donate-continue">
        {t("donate.continue")}
      </button>
      {error ? (
        <p className="error-text" role="alert">
          {t("chat.error.generic")}
        </p>
      ) : null}
      <p className="muted">{t("donate.cardNote")}</p>
      <p className="muted">{t("donate.noReceipt")}</p>
    </form>
  );
}
