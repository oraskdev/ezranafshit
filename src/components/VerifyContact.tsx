"use client";

import { useState } from "react";
import { useI18n } from "./I18nProvider";

export function VerifyContact({ token }: { token: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "ok" | "fail">("idle");
  if (state !== "idle")
    return (
      <div className={`notice ${state === "ok" ? "" : "notice--warn"}`} role="status" data-testid={state === "ok" ? "verify-ok" : "verify-fail"}>
        {t(state === "ok" ? "contacts.verify.ok" : "contacts.verify.fail")}
      </div>
    );
  return (
    <div className="stack">
      <p>{t("contacts.verify.ask")}</p>
      <button
        type="button"
        className="btn btn--primary btn--xl"
        data-testid="verify-confirm"
        onClick={async () => {
          try {
            const res = await fetch("/api/contacts/verify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) });
            const j = (await res.json()) as { verified?: boolean };
            setState(res.ok && j.verified ? "ok" : "fail");
          } catch {
            setState("fail");
          }
        }}
      >
        {t("contacts.verify.confirm")}
      </button>
    </div>
  );
}
