"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";

export type NavIcon = "overview" | "traffic" | "search" | "models" | "finance" | "content" | "safety" | "operations" | "audit" | "release";
export interface NavGroup {
  title: string;
  items: { href: string; label: string; icon: NavIcon }[];
}

const ICONS: Record<NavIcon, string[]> = {
  overview: ["M3 3h6v6H3z", "M11 3h6v6h-6z", "M3 11h6v6H3z", "M11 11h6v6h-6z"],
  traffic: ["M3 17h14", "M3 13l4-4 3 3 6-7", "M13 5h3v3"],
  search: ["M9 15A6 6 0 1 0 9 3a6 6 0 0 0 0 12z", "M13.5 13.5L17 17"],
  models: ["M6 6h8v8H6z", "M8.5 3v3M11.5 3v3M8.5 14v3M11.5 14v3M3 8.5h3M3 11.5h3M14 8.5h3M14 11.5h3"],
  finance: ["M3 6h14v9H3z", "M3 9h14", "M13 12.5h1.5"],
  content: ["M5 3h7l3 3v11H5z", "M12 3v3h3", "M7.5 10h5M7.5 13h5"],
  safety: ["M10 3l6 2v4.5c0 3.6-2.5 6.3-6 7.5-3.5-1.2-6-3.9-6-7.5V5z", "M7.5 10l2 2 3.2-3.6"],
  operations: ["M3 6h9M15 6h2M3 14h2M8 14h9", "M13.5 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4z", "M6.5 16a2 2 0 1 0 0-4 2 2 0 0 0 0 4z"],
  audit: ["M6 4h8v13H6z", "M8 3h4v2H8z", "M8.5 9h3M8.5 12h3"],
  release: ["M5 17V3", "M5 4h9l-1.8 3L14 10H5"],
};

function Icon({ name }: { name: NavIcon }) {
  return (
    <svg className="adm-nav__icon" viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {ICONS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}

/** The console's navigation: a side list on wide screens, one scrollable row on phones. Marks the open page. */
export function AdminNav({ groups }: { groups: NavGroup[] }) {
  const pathname = usePathname() ?? "";
  const bar = useRef<HTMLElement>(null);
  const isCurrent = (href: string) => (href === "/admin" ? pathname === "/admin" || pathname.startsWith("/admin/metric") : pathname === href || pathname.startsWith(`${href}/`));
  useEffect(() => {
    // On a phone the row scrolls sideways: bring the open page's item into view without moving the page itself.
    const el = bar.current;
    const active = el?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!el || !active || el.scrollWidth <= el.clientWidth) return;
    const box = el.getBoundingClientRect();
    const item = active.getBoundingClientRect();
    el.scrollLeft += item.left - box.left - (box.width - item.width) / 2;
  }, [pathname]);
  return (
    <nav className="admin-nav adm-nav" aria-label="ניווט ניהול" ref={bar}>
      {groups.map((g, i) => (
        <div className="adm-nav__group" key={g.title}>
          <span className="adm-nav__heading" id={`adm-nav-${i}`}>
            {g.title}
          </span>
          <ul aria-labelledby={`adm-nav-${i}`}>
            {g.items.map((n) => (
              <li key={n.href}>
                <Link className="adm-nav__link" href={n.href} aria-current={isCurrent(n.href) ? "page" : undefined}>
                  <Icon name={n.icon} />
                  <span>{n.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}
