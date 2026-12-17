"use client";

import { useState } from "react";
import { useI18n } from "./I18nProvider";

/** Progressive enhancement: the number is always visible and selectable without JavaScript. */
export function CopyNumber({ value }: { value: string }) {
  const { t } = useI18n();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="btn btn--quiet btn--small"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 2500);
        } catch {
          setCopied(false);
        }
      }}
    >
      <span aria-live="polite">{copied ? t("help.copied") : t("help.copy")}</span>
    </button>
  );
}
