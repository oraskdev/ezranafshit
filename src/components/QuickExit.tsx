"use client";

import { useEffect } from "react";
import { useI18n } from "./I18nProvider";

/**
 * Quick exit. Announces the exit to any live conversation (which stops audio tracks,
 * aborts requests, ends the session and clears its state), then replaces the current
 * history entry with a neutral page. Browser history before this page is not erased;
 * the help and privacy pages explain that limitation.
 */
export function quickExit() {
  try {
    window.dispatchEvent(new CustomEvent("hfy:quick-exit"));
    void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ type: "quick_exit" }), keepalive: true }).catch(() => undefined);
  } finally {
    document.title = "";
    window.location.replace("/exit");
  }
}

export function QuickExit() {
  const { t } = useI18n();
  useEffect(() => {
    let last = 0;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const now = Date.now();
      if (e.shiftKey || now - last < 600) quickExit();
      last = now;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <button type="button" className="btn btn--quiet btn--small" onClick={quickExit} title={t("nav.quickExitHint")} data-testid="quick-exit">
      {t("nav.quickExit")}
    </button>
  );
}
