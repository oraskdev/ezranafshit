"use client";

import { useState } from "react";
import QRCode from "qrcode";

/** Draws the authenticator key as a QR code with plain SVG rectangles (no inline HTML, no external request). */
function SetupQr({ value }: { value: string }) {
  const qr = QRCode.create(value, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.data[y * n + x]) d += `M${x + 2} ${y + 2}h1v1h-1z`;
  return (
    <svg viewBox={`0 0 ${n + 4} ${n + 4}`} width="220" height="220" role="img" aria-label="קוד QR להוספת החשבון לאפליקציית האימות" style={{ background: "#fff", borderRadius: 8 }} data-testid="admin-totp-qr">
      <path d={d} fill="#000" />
    </svg>
  );
}

/** Two-step sign-in: password, then a six-digit code from the authenticator app. */
export function AdminLogin() {
  const [step, setStep] = useState<"password" | "totp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [enroll, setEnroll] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const post = async (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (step === "password") {
          const res = await post("/api/admin/login", { email, password });
          if (res.ok) {
            const data = (await res.json().catch(() => ({}))) as { next?: string; enroll?: { secret: string; otpauthUrl: string } | null };
            setPassword("");
            if (data.next === "done") return window.location.assign("/admin");
            setEnroll(data.enroll ?? null);
            setStep("totp");
          }
          else setError(res.status === 429 ? "יותר מדי ניסיונות. נסו שוב מאוחר יותר." : "הפרטים אינם נכונים או שהחשבון נעול.");
        } else {
          const res = await post("/api/admin/totp", { code });
          if (res.ok) window.location.assign("/admin");
          else setError("הקוד אינו נכון.");
        }
      }}
    >
      {step === "password" ? (
        <>
          <div>
            <label htmlFor="a-email">דוא״ל</label>
            <input id="a-email" type="email" dir="ltr" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} data-testid="admin-email" />
          </div>
          <div>
            <label htmlFor="a-pass">סיסמה</label>
            <input id="a-pass" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} data-testid="admin-password" />
          </div>
        </>
      ) : (
        <div className="stack">
          {enroll ? (
            <div className="notice stack" data-testid="admin-totp-setup">
              <strong>כניסה ראשונה: הגדרת אימות דו-שלבי</strong>
              <span>1. מתקינים בטלפון אפליקציית אימות, למשל Google Authenticator או Microsoft Authenticator.</span>
              <span>2. באפליקציה בוחרים ״הוספת חשבון״ וסורקים את הקוד הזה:</span>
              <SetupQr value={enroll.otpauthUrl} />
              <span>
                אם אי אפשר לסרוק, מקלידים באפליקציה את המפתח: <code dir="ltr" className="num" style={{ wordBreak: "break-all" }}>{enroll.secret}</code>
              </span>
              <span>3. מקלידים כאן את 6 הספרות שהאפליקציה מציגה. המפתח מוצג רק עד הכניסה המוצלחת הראשונה.</span>
            </div>
          ) : null}
          <label htmlFor="a-code">קוד אימות בן 6 ספרות מהאפליקציה</label>
          <input id="a-code" type="text" inputMode="numeric" pattern="[0-9]{6}" dir="ltr" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} data-testid="admin-totp" />
        </div>
      )}
      <button className="btn btn--primary" type="submit" data-testid="admin-submit">
        {step === "password" ? "המשך" : "כניסה"}
      </button>
      {error ? (
        <p className="error-text" role="alert" data-testid="admin-error">
          {error}
        </p>
      ) : null}
    </form>
  );
}
