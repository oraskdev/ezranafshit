import type { ReactNode } from "react";
import { ROLE_PERMISSIONS, type AdminIdentity, type Permission } from "@/admin/auth";
import { ROLE_HE } from "@/admin/labels";
import { AdminNav, type NavIcon } from "./AdminNav";
import { LogoutButton } from "./LogoutButton";

const NAV: { title: string; items: { href: string; label: string; icon: NavIcon; permission: Permission }[] }[] = [
  { title: "סקירה", items: [{ href: "/admin", label: "סקירה כללית", icon: "overview", permission: "view_dashboard" }] },
  {
    title: "תנועה וקידום",
    items: [
      { href: "/admin/traffic", label: "תנועה ומבקרים", icon: "traffic", permission: "view_dashboard" },
      { href: "/admin/seo", label: "קידום בחיפוש", icon: "search", permission: "view_dashboard" },
    ],
  },
  { title: "שיחות ומודלים", items: [{ href: "/admin/models", label: "מודלים", icon: "models", permission: "view_dashboard" }] },
  { title: "כספים", items: [{ href: "/admin/finance", label: "כספים ותקציב", icon: "finance", permission: "view_finance" }] },
  {
    title: "תוכן ובטיחות",
    items: [
      { href: "/admin/content", label: "תוכן", icon: "content", permission: "review_content" },
      { href: "/admin/safety", label: "בטיחות ומאגר סיוע", icon: "safety", permission: "review_resources" },
    ],
  },
  {
    title: "מערכת",
    items: [
      { href: "/admin/operations", label: "תפעול ומתגים", icon: "operations", permission: "manage_flags" },
      { href: "/admin/audit", label: "יומן ביקורת", icon: "audit", permission: "view_audit" },
      { href: "/admin/release", label: "מוכנות לשחרור", icon: "release", permission: "view_dashboard" },
    ],
  },
];

/**
 * Hebrew admin frame: navigation beside the page on wide screens, a scrollable row above it on phones.
 * Navigation only lists what the role may open; pages enforce access again on the server.
 */
export function AdminShell({ identity, title, lead, forbidden, children }: { identity: AdminIdentity; title: string; lead?: ReactNode; forbidden?: boolean; children: ReactNode }) {
  const perms = ROLE_PERMISSIONS[identity.role];
  const groups = NAV.map((g) => ({ title: g.title, items: g.items.filter((n) => perms.includes(n.permission)).map(({ href, label, icon }) => ({ href, label, icon })) })).filter((g) => g.items.length > 0);
  return (
    <div className="adm-frame" lang="he" dir="rtl">
      <aside className="adm-side" aria-label="ממשק ניהול">
        <p className="adm-side__brand">ממשק ניהול</p>
        <AdminNav groups={groups} />
        <div className="adm-side__user">
          <span className="adm-side__who">
            <span className="num adm-side__mail" title={identity.email}>{identity.email}</span>
            <span className="adm-side__role">{ROLE_HE[identity.role]}</span>
          </span>
          <LogoutButton />
        </div>
      </aside>
      <main id="main" className="adm-main">
        <header className="adm-head">
          <h1>{title}</h1>
          {lead && !forbidden ? <p className="adm-lead">{lead}</p> : null}
        </header>
        {forbidden ? (
          <div className="notice notice--warn" role="alert" data-testid="admin-forbidden">
            אין לתפקיד שלך הרשאה לצפות בעמוד הזה.
          </div>
        ) : (
          children
        )}
      </main>
    </div>
  );
}
