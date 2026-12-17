"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "./I18nProvider";

/**
 * Tells the site's own server that a page was opened: the path, the host of the page the visit came from
 * and a campaign tag if the link carried one. No cookie, no identifier, no third party. The first page of a
 * visit reports where the visit came from; later pages inside the site report an internal move.
 */
export function PageViewBeacon() {
  const pathname = usePathname();
  const { locale } = useI18n();
  const first = useRef(true);
  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    let ref = "";
    let utm = "";
    try {
      if (first.current) {
        ref = document.referrer ? new URL(document.referrer).host : "";
        utm = new URLSearchParams(window.location.search).get("utm_source") ?? "";
      } else ref = window.location.host;
    } catch {
      /* unreadable referrer: counted as direct */
    }
    first.current = false;
    const body = JSON.stringify({ type: "page_view", path: pathname, ref: ref.slice(0, 100) || undefined, utm: utm.slice(0, 60) || undefined, language: locale });
    void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
  }, [pathname, locale]);
  return null;
}
