/**
 * Smoke test against a running instance. Usage: BASE_URL=https://… [BASIC_AUTH=user:pass] tsx scripts/smoke.ts
 * Covers: health, readiness, unauthenticated denial when a gate is expected, help page with verified
 * numbers and dates, a full guest text conversation, session revocation, admin denial, noindex.
 */
const base = (process.env.BASE_URL ?? "http://localhost:3000").replace(/\/$/, "");
const basic = process.env.BASIC_AUTH;
const expectGate = process.env.EXPECT_GATE === "true" || Boolean(basic);
const auth: Record<string, string> = basic ? { authorization: `Basic ${Buffer.from(basic).toString("base64")}` } : {};
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const get = (path: string, headers: Record<string, string> = auth) => fetch(base + path, { headers, redirect: "manual" });

export {};
async function main() {
  const health = await fetch(`${base}/api/health`);
  check("health endpoint answers", health.status === 200);
  const ready = await fetch(`${base}/api/ready`);
  const readyJson = (await ready.json().catch(() => ({}))) as { status?: string; simulated?: string[]; environment?: string };
  check("readiness is ready", ready.status === 200 && readyJson.status === "ready", `env=${readyJson.environment} simulated=${(readyJson.simulated ?? []).join("|") || "none"}`);

  if (expectGate) {
    const denied = await get("/", {});
    check("unauthenticated client is denied", denied.status === 401, `status ${denied.status}`);
    const deniedApi = await fetch(`${base}/api/session/start`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    check("unauthenticated API is denied", deniedApi.status === 401, `status ${deniedApi.status}`);
    const wrong = await get("/", { authorization: `Basic ${Buffer.from("x:wrong-password-000").toString("base64")}` });
    check("wrong gate password is denied", wrong.status === 401);
  }

  const home = await get("/");
  check("home page loads", home.status === 200);
  check("noindex header present", /noindex/.test(home.headers.get("x-robots-tag") ?? ""), home.headers.get("x-robots-tag") ?? "missing");
  check("content security policy present", (home.headers.get("content-security-policy") ?? "").includes("default-src 'self'"));

  const help = await get("/help");
  const helpHtml = await help.text();
  check("help page loads without cookies or JS", help.status === 200 && helpHtml.includes('href="tel:101"') && helpHtml.includes('href="tel:100"'));
  check("help page shows verification dates", /data-testid="verified-date"/.test(helpHtml));

  const origin = { origin: base, "content-type": "application/json", ...auth };
  const start = await fetch(`${base}/api/session/start`, { method: "POST", headers: origin, body: JSON.stringify({ channel: "text", locale: "he", country: "IL", adultConfirmed: true, disclosureAccepted: true }) });
  const s = (await start.json().catch(() => ({}))) as { credential?: string; context?: string; error?: { code?: string } };
  check("guest session starts without login", start.status === 200 && Boolean(s.credential), s.error?.code ?? "");
  if (s.credential) {
    const withSession = { ...origin, "x-session-credential": s.credential };
    const turn = await fetch(`${base}/api/chat/turn`, { method: "POST", headers: withSession, body: JSON.stringify({ text: "שלום, רציתי לדבר", context: s.context, turnId: "smoke-turn-0001" }) });
    const body = await turn.text();
    check("text turn streams a reply", turn.status === 200 && body.includes('"type":"final"'));
    const end = await fetch(`${base}/api/session/end`, { method: "POST", headers: withSession });
    check("session ends", end.status === 200);
    const again = await fetch(`${base}/api/chat/turn`, { method: "POST", headers: withSession, body: JSON.stringify({ text: "עוד משהו", context: s.context, turnId: "smoke-turn-0002" }) });
    check("ended session cannot be used again", again.status === 401);
  }
  const admin = await get("/admin");
  check("admin requires sign-in", admin.status === 307 || admin.status === 302 || admin.status === 303, `status ${admin.status}`);
  const exp = await get("/api/admin/export?metric=session_started");
  check("admin export denied without session", exp.status === 401);
  const robots = await get("/robots.txt");
  check("robots.txt disallows everything", (await robots.text()).includes("Disallow: /"));
  console.log(failures === 0 ? "SMOKE OK" : `SMOKE FAILED (${failures})`);
  process.exit(failures === 0 ? 0 : 1);
}
main().catch((e) => {
  console.error("smoke crashed:", e instanceof Error ? e.message : e);
  process.exit(1);
});
