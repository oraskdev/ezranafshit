"use client";

import { useState } from "react";

/** Two-step sign-in: password, then a six-digit code from the authenticator app. */
export function AdminLogin() {
  const [step, setStep] = useState<"password" | "totp">("password");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const post = async (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return (
    <form
      className="card stack"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        if (step === "password") {
          const res = await post("/api/admin/login", { email, password });
          if (res.ok) setStep("totp");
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
        <div>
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
