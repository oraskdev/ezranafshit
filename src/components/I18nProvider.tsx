"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import type { Locale, MessageKey } from "@/i18n";

interface Ctx {
  locale: Locale;
  dir: "rtl" | "ltr";
  catalog: Record<MessageKey, string>;
  brandName: string;
}
const I18nContext = createContext<Ctx | null>(null);

export function I18nProvider({ value, children }: { value: Ctx; children: ReactNode }) {
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n() {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error("I18nProvider missing");
  const t = useCallback(
    (key: MessageKey, vars: Record<string, string | number> = {}) =>
      (ctx.catalog[key] ?? key).replace(/\{(\w+)\}/g, (_, name: string) => String(name === "brand" ? ctx.brandName : (vars[name] ?? `{${name}}`))),
    [ctx],
  );
  return { t, locale: ctx.locale, dir: ctx.dir, brandName: ctx.brandName };
}
