"use client";

import { useState } from "react";

/** Stand-in for a provider-hosted payment page. It has no card fields at all: only outcome buttons. */
export function SandboxCheckout({ providerRef, kind, amountMinor, currency }: { providerRef: string; kind: string; amountMinor: number; currency: string }) {
  const [result, setResult] = useState<string | null>(null);
  const send = async (outcome: string) => {
    const res = await fetch("/api/payments/sandbox/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ providerRef, outcome, kind, amountMinor, currency }) });
    const j = (await res.json().catch(() => ({}))) as { status?: string; duplicate?: boolean };
    setResult(res.ok ? `${j.status}${j.duplicate ? " (duplicate ignored)" : ""}` : "error");
    if (res.ok && outcome === "success") window.setTimeout(() => window.location.assign("/donate?status=thanks"), 600);
  };
  return (
    <div className="card stack" dir="ltr" lang="en">
      <p>
        <strong>SANDBOX PAYMENT PAGE</strong> — simulation of a provider-hosted checkout. No real charge. Do not enter card details anywhere.
      </p>
      <p>
        Reference <code>{providerRef}</code> · {kind} · {(amountMinor / 100).toFixed(2)} {currency}
      </p>
      <div className="row">
        <button className="btn btn--primary" type="button" onClick={() => void send("success")} data-testid="sbx-success">
          Simulate successful payment
        </button>
        <button className="btn" type="button" onClick={() => void send("failure")} data-testid="sbx-failure">
          Simulate failure
        </button>
        <button className="btn" type="button" onClick={() => void send("refund")} data-testid="sbx-refund">
          Simulate refund
        </button>
      </div>
      {result ? (
        <p role="status" data-testid="sbx-result">
          Result: {result}
        </p>
      ) : null}
    </div>
  );
}
