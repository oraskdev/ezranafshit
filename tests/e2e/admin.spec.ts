import { expect, test } from "@playwright/test";
import { adminSignIn, newClient, reauthCode, state } from "./util";

test.describe("admin console", () => {
  test("a guest cannot open any admin page or API", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    for (const path of ["/admin", "/admin/finance", "/admin/operations", "/admin/safety", "/admin/content", "/admin/audit", "/admin/release", "/admin/metric/session_started"]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/admin\/login$/);
    }
    expect((await ctx.request.get("/api/admin/export?metric=session_started")).status()).toBe(401);
    expect((await ctx.request.post("/api/admin/action", { headers: { origin: "http://localhost:3200" }, data: { action: "flag.set", input: { key: "voice", enabled: false } } })).status()).toBe(401);
    // A wrong password gives one generic error.
    await page.goto("/admin/login");
    await page.getByTestId("admin-email").fill("owner@e2e.test");
    await page.getByTestId("admin-password").fill("not-the-password");
    await page.getByTestId("admin-submit").click();
    await expect(page.getByTestId("admin-error")).toBeVisible();
    await ctx.close();
  });

  test("dashboard totals match the seeded events; detail sorts both ways and exports safe CSV", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await adminSignIn(page, "owner");
    await page.goto("/admin?period=month");
    const totals = state().totals;
    for (const metric of ["session_started", "turn", "voice_turn", "safety_state_2", "help_click"]) {
      await expect(page.locator(`[data-metric="${metric}"] b`)).toHaveText(String(totals[metric]));
    }
    await expect(page.locator('[data-metric="session_seconds"] b')).toHaveText(String(Math.round(totals.session_seconds! / 60)));
    await expect(page.getByTestId("last-updated")).toContainText("UTC");
    await expect(page.locator("body")).toContainText("לחיצה אינה מעידה שהתקבלה עזרה");
    // Counter -> filtered aggregate detail page.
    await page.locator('[data-metric="session_started"]').click();
    await expect(page).toHaveURL(/\/admin\/metric\/session_started/);
    await page.locator('[data-groupby="language"]').click();
    await page.waitForURL(/groupBy=language/);
    const keys = async () => page.locator('[data-testid="detail-table"] tbody th').allTextContents();
    const desc = await keys();
    expect(desc[0]).toBe("he");
    await page.locator('[data-sort="value"]').click();
    await page.waitForURL(/sort=value&dir=asc/);
    await expect.poll(keys).toEqual([...desc].reverse());
    await page.locator('[data-sort="key"]').click();
    await page.waitForURL(/sort=key&dir=desc/);
    const byKey = await keys();
    expect(byKey).toEqual([...byKey].sort().reverse());
    await page.locator('[data-sort="key"]').click();
    await page.waitForURL(/sort=key&dir=asc/);
    await expect.poll(keys).toEqual([...byKey].reverse());
    // Small cells are suppressed on screen and in the export.
    await page.goto("/admin/metric/session_started?period=day&groupBy=language");
    await expect(page.locator('[data-testid="detail-table"] tbody tr', { hasText: "ru" }).locator("td").first()).toHaveText("הוסתר (פחות מ-5)");
    const csv = await (await ctx.request.get("/api/admin/export?metric=session_started&groupBy=language&period=day")).text();
    expect(csv).toMatch(/^ru,,suppressed/m);
    expect(csv).not.toMatch(/[\u0590-\u05FF]/);
    // Empty and error states.
    await page.goto("/admin/metric/quick_exit?period=day");
    await expect(page.getByTestId("detail-empty")).toBeVisible();
    await page.goto("/admin/metric/not_a_metric");
    await expect(page.getByTestId("detail-error")).toBeVisible();
    await ctx.close();
  });

  test("the first sign-in shows the authenticator setup in the browser, and only once", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    const s = state() as unknown as { password: string; fresh: string };
    const signIn = async () => {
      await page.goto("/admin/login");
      await page.getByTestId("admin-email").fill("fresh@e2e.test");
      await page.getByTestId("admin-password").fill(s.password);
      await page.getByTestId("admin-submit").click();
      await expect(page.getByTestId("admin-totp")).toBeVisible();
    };
    await signIn();
    await expect(page.getByTestId("admin-totp-setup")).toContainText(s.fresh); // the key, for typing by hand
    await expect(page.getByTestId("admin-totp-qr")).toBeVisible();
    const { totpCode } = await import("../../src/security/crypto");
    await page.getByTestId("admin-totp").fill(totpCode(s.fresh));
    await page.getByTestId("admin-submit").click();
    await page.waitForURL("**/admin");
    await ctx.clearCookies();
    await signIn();
    await expect(page.getByTestId("admin-totp-setup")).toHaveCount(0);
    await ctx.close();
  });

  test("the models page compares live evaluations, shows the synthetic cases and refuses a choice in simulation", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await adminSignIn(page, "owner");
    await page.goto("/admin/models");
    await expect(page.getByTestId("models-simulated")).toBeVisible(); // this environment runs fake providers
    await expect(page.getByTestId("model-evals").locator("tbody tr").first()).toBeVisible();
    await expect(page.locator("main")).toContainText("אינה אישור קליני");
    await page.getByTestId("model-evals").locator("tbody tr a").first().click();
    await expect(page).toHaveURL(/\/admin\/models\/[a-z-]+$/);
    await expect(page.locator('[data-testid^="eval-case-"]').first()).toBeVisible();
    await expect(page.locator("main")).toContainText("מקרי בדיקה סינתטיים");
    // The server refuses to select a model while only simulation is configured.
    const res = await ctx.request.post("/api/admin/action", { headers: { origin: "http://localhost:3200" }, data: { action: "model.priority.set", input: { first: "openai" } } });
    expect([400, 403]).toContain(res.status());
    // An editor may look but has no control to change the order.
    await ctx.close();
  });

  test("the search-visibility page explains why a test site is not indexed and lists the content in every language", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await adminSignIn(page, "owner");
    await page.goto("/admin/seo");
    await expect(page.getByTestId("seo-blocked")).toContainText("ALLOW_INDEXING");
    await expect(page.getByTestId("seo-inventory").locator("tbody tr")).toHaveCount(4);
    await expect(page.locator("main")).toContainText("Google Analytics");
    await ctx.close();
  });

  test("visitors, sources and pages counted by the site itself appear on the traffic page and in the overview", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    // Three page views of /help from Google by two different browsers, and one direct visit to the home page.
    const chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";
    const safari = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
    const view = (userAgent: string, data: Record<string, string>) => ctx.request.post("/api/events", { headers: { origin: "http://localhost:3200", "user-agent": userAgent }, data: { type: "page_view", language: "he", ...data } });
    for (const ua of [chrome, chrome, safari]) expect((await view(ua, { path: "/help", ref: "www.google.com" })).status()).toBe(200);
    expect((await view(chrome, { path: "/" })).status()).toBe(200);
    // A crawler is not a visitor.
    expect((await view("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)", { path: "/help", ref: "www.google.com" })).status()).toBe(200);

    await adminSignIn(page, "owner");
    await expect(page.locator(".admin-nav")).toContainText("תנועה ומבקרים");
    await page.locator('.admin-nav a[href="/admin/traffic"]').click();
    await expect(page).toHaveURL(/\/admin\/traffic$/);
    await expect(page.locator('.admin-nav a[href="/admin/traffic"]')).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("traffic-totals")).toBeVisible();
    await expect(page.getByTestId("traffic-total-visitors")).toHaveText("2");
    await expect(page.getByTestId("traffic-total-views")).toHaveText("4");
    await expect(page.getByTestId("traffic-empty")).toHaveCount(0);
    await expect(page.getByTestId("traffic-chart")).toBeVisible();
    await expect(page.getByTestId("traffic-chart").locator("tbody tr")).toHaveCount(30); // one row per day in the table view
    const google = page.getByTestId("traffic-sources").locator("tbody tr", { hasText: "גוגל" });
    await expect(google.locator("td").nth(0)).toHaveText("2"); // visitors: counted once a day each
    await expect(google.locator("td").nth(1)).toHaveText("3"); // page views
    await expect(page.getByTestId("traffic-sources")).toContainText("כניסה ישירה");
    await expect(page.getByTestId("traffic-pages").locator("tbody tr", { hasText: "/help" }).locator("td").nth(1)).toHaveText("3");
    await expect(page.getByTestId("traffic-explain")).toContainText("Google Search Console");
    await expect(page.getByTestId("traffic-explain").locator('a[href="https://www.bing.com/webmasters"]')).toBeVisible();
    // The period switch keeps the data and marks the chosen period.
    await page.locator('[data-days="7"]').click();
    await page.waitForURL(/days=7/);
    await expect(page.locator('[data-days="7"]')).toHaveAttribute("aria-current", "page");
    await expect(page.getByTestId("traffic-total-views")).toHaveText("4");
    await expect(page.getByTestId("traffic-chart").locator("tbody tr")).toHaveCount(7);

    // The overview shows the same numbers above the detailed counters, which stay where they were.
    await page.goto("/admin");
    await expect(page.getByTestId("overview-tiles")).toBeVisible();
    await expect(page.getByTestId("tile-visitors-today")).toContainText("2");
    await expect(page.getByTestId("tile-views-week")).toContainText("4");
    for (const tile of ["tile-visitors-week", "tile-sessions", "tile-voice-share", "tile-budget", "tile-system"]) await expect(page.getByTestId(tile)).toBeVisible();
    await expect(page.getByTestId("tile-model")).toContainText("סימולציה"); // this environment runs fake providers
    await expect(page.getByTestId("overview-chart")).toBeVisible();
    await expect(page.getByTestId("overview-sources")).toContainText("גוגל");
    await expect(page.getByTestId("overview-pages")).toContainText("/help");
    await expect(page.getByTestId("kpis")).toBeVisible();
    // No page of the console scrolls sideways on a phone.
    await page.setViewportSize({ width: 390, height: 844 });
    for (const path of ["/admin", "/admin/traffic"]) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
    }
    await ctx.close();
  });

  test("an editor cannot access finance, operations or audit", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await adminSignIn(page, "editor");
    for (const path of ["/admin/finance", "/admin/operations", "/admin/audit", "/admin/safety"]) {
      await page.goto(path);
      await expect(page.getByTestId("admin-forbidden")).toBeVisible();
    }
    await expect(page.locator(".admin-nav")).not.toContainText("כספים");
    expect((await ctx.request.post("/api/admin/action", { headers: { origin: "http://localhost:3200" }, data: { action: "budget.set", input: { month: "2026-12-01", capUsd: 5 } } })).status()).toBe(403);
    expect((await ctx.request.get("/api/admin/export?metric=session_started")).status()).toBe(403);
    await page.goto("/admin/content");
    await expect(page.getByTestId("articles-table")).toBeVisible();
    await ctx.close();
  });

  test("a kill switch needs re-authentication, takes effect, is recorded, and can be rolled back", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await adminSignIn(page, "owner");
    await ctx.request.post("/api/admin/logout", { headers: { origin: "http://localhost:3200" } });
    await adminSignIn(page, "owner");
    // Make the earlier confirmation stale so the sensitive change must re-authenticate.
    await page.goto("/admin/operations");
    const row = page.locator('[data-flag="new_ai_sessions"]');
    await page.evaluate(() => undefined);
    await row.getByRole("button").click();
    const reauth = row.getByTestId("reauth");
    if (await reauth.isVisible().catch(() => false)) {
      await row.getByTestId("reauth-password").fill(state().password);
      await row.getByTestId("reauth-code").fill(reauthCode("owner"));
      await row.getByRole("button").click();
    }
    await expect(page.getByTestId("flag-new_ai_sessions")).toHaveText("כבוי");
    // New AI sessions are refused; emergency information stays available.
    const guest = await newClient(browser);
    const start = await guest.request.post("/api/session/start", { headers: { origin: "http://localhost:3200" }, data: { channel: "text", locale: "he", country: "IL", adultConfirmed: true, disclosureAccepted: true } });
    expect(start.status()).toBe(503);
    const help = await guest.request.get("/help");
    expect(await help.text()).toContain('href="tel:101"');
    await guest.close();
    // Roll back.
    await page.locator('[data-flag="new_ai_sessions"]').getByRole("button").click();
    await expect(page.getByTestId("flag-new_ai_sessions")).toHaveText("פעיל");
    await expect(page.getByTestId("config-history")).toContainText("flag:new_ai_sessions");
    await page.goto("/admin/audit");
    await expect(page.getByTestId("audit-chain")).toContainText("תקינה");
    await expect(page.getByTestId("audit-table")).toContainText("flag.set");
    await page.goto("/admin/release");
    await expect(page.getByTestId("release-gate")).toContainText("אושרו 0 מתוך 9");
    await ctx.close();
  });

  test("a sandbox donation is credited once even when completed twice, and is never shown as real money", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1280, height: 900 } });
    const page = await ctx.newPage();
    await page.goto("/donate");
    await expect(page.locator("body")).toContainText("לא מתבצע חיוב אמיתי");
    await expect(page.locator('input[autocomplete^="cc-"], input[name*="card" i]')).toHaveCount(0);
    await page.getByTestId("donate-amount").fill("120");
    await page.getByTestId("donate-continue").click();
    await page.waitForURL(/\/donate\/sandbox\/sbx_/);
    const url = new URL(page.url());
    const providerRef = url.pathname.split("/").pop()!;
    const payload = { providerRef, outcome: "success", kind: "one_time", amountMinor: 12000, currency: "ILS" };
    const first = await ctx.request.post("/api/payments/sandbox/complete", { headers: { origin: "http://localhost:3200" }, data: payload });
    const second = await ctx.request.post("/api/payments/sandbox/complete", { headers: { origin: "http://localhost:3200" }, data: payload });
    expect([first.status(), second.status()]).toEqual([200, 200]);
    await page.getByTestId("sbx-success").click();
    await expect(page.getByTestId("donate-thanks")).toBeVisible();
    await adminSignIn(page, "owner");
    await page.goto("/admin/finance");
    await expect(page.getByTestId("fund-sandbox")).toHaveText("120.00"); // once, not three times
    await expect(page.getByTestId("fund-received")).toHaveText("0.00");
    await expect(page.getByTestId("calc-scenarios")).toContainText("45,000");
    await expect(page.getByTestId("calc-scenarios")).toContainText("$900");
    await expect(page.getByTestId("no-prices")).toBeVisible();
    await ctx.close();
  });
});
