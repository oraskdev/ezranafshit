import type { Metadata } from "next";
import { AdminLogin } from "@/components/admin/AdminLogin";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "כניסת מנהלים", robots: { index: false, follow: false } };

export default function AdminLoginPage() {
  return (
    <main id="main" lang="he" dir="rtl">
      <h1>כניסת מנהלים</h1>
      <p className="muted">הגישה מותרת למורשים בלבד. כל פעולה נרשמת ביומן ביקורת. אין בממשק הזה גישה לתוכן שיחות.</p>
      <AdminLogin />
    </main>
  );
}
