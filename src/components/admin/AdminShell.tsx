import Link from "next/link";
import type { ReactNode } from "react";
import { ROLE_PERMISSIONS, type AdminIdentity, type Permission } from "@/admin/auth";
import { LogoutButton } from "./LogoutButton";

const ROLE_HE: Record<string, string> = { owner: "בעלים", operations: "תפעול", finance: "כספים", content_reviewer: "סוקר תוכן", safety_reviewer: "סוקר בטיחות", auditor: "מבקר" };
const NAV: { href: string; label: string; permission: Permission }[] = [
  { href: "/admin", label: "לוח מחוונים", permission: "view_dashboard" },
  { href: "/admin/finance", label: "כספים ותקציב", permission: "view_finance" },
  { href: "/admin/models", label: "מודלים", permission: "view_dashboard" },
  { href: "/admin/operations", label: "תפעול ומתגים", permission: "manage_flags" },
  { href: "/admin/safety", label: "בטיחות ומאגר סיוע", permission: "review_resources" },
  { href: "/admin/content", label: "תוכן", permission: "review_content" },
  { href: "/admin/seo", label: "קידום בחיפוש", permission: "view_dashboard" },
  { href: "/admin/audit", label: "יומן ביקורת", permission: "view_audit" },
  { href: "/admin/release", label: "מוכנות לשחרור", permission: "view_dashboard" },
];

/** Hebrew admin frame. Navigation only lists what the role may open; pages enforce access again on the server. */
export function AdminShell({ identity, title, forbidden, children }: { identity: AdminIdentity; title: string; forbidden?: boolean; children: ReactNode }) {
  const perms = ROLE_PERMISSIONS[identity.role];
  return (
    <main id="main" className="wide" lang="he" dir="rtl">
      <nav className="admin-nav" aria-label="ניווט ניהול">
        {NAV.filter((n) => perms.includes(n.permission)).map((n) => (
          <Link key={n.href} href={n.href}>
            {n.label}
          </Link>
        ))}
        <span className="muted" style={{ marginInlineStart: "auto", alignSelf: "center" }}>
          <span className="num">{identity.email}</span> · {ROLE_HE[identity.role]}
        </span>
        <LogoutButton />
      </nav>
      <h1>{title}</h1>
      {forbidden ? (
        <div className="notice notice--warn" role="alert" data-testid="admin-forbidden">
          אין לתפקיד שלך הרשאה לצפות בעמוד הזה.
        </div>
      ) : (
        children
      )}
    </main>
  );
}
