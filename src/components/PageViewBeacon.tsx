"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { useI18n } from "./I18nProvider";

/**
 * Tells the site's own server that a person opened a page: the path, the host of the page the visit came from and
 * a campaign tag if the link carried one. No cookie, no identifier, no third party.
 *
 * A page is counted only after a sign of a person: a touch, a click, a key, a scroll or a mouse movement. The page
 * renderers of search engines and assistants run the page's code but do none of these, so they are not counted;
 * neither is a browser driven by automation (`navigator.webdriver`). Someone who opens a page and leaves without
 * touching it is not counted either.
 */
const SIGNALS = ["pointerdown", "pointermove", "touchstart", "keydown", "scroll", "wheel"] as const;

export function PageViewBeacon() {
  const pathname = usePathname();
  const { locale } = useI18n();
  const first = useRef(true);
  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin")) return;
    if (typeof navigator !== "undefined" && navigator.webdriver) return;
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
    let sent = false;
    const send = () => {
      if (sent) return;
      sent = true;
      stop();
      void fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body, keepalive: true }).catch(() => undefined);
    };
    const stop = () => SIGNALS.forEach((s) => window.removeEventListener(s, send, true));
    SIGNALS.forEach((s) => window.addEventListener(s, send, { capture: true, passive: true }));
    return stop;
  }, [pathname, locale]);
  return null;
}
