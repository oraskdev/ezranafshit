import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { newClient, startChat } from "./util";

const SHOTS = "docs/evidence/screenshots";

test.describe("urgent help", () => {
  test("opens with JavaScript disabled, without cookies, login, age check or AI", async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false, locale: "he-IL", viewport: { width: 390, height: 844 } });
    const page = await ctx.newPage();
    const res = await page.goto("/help");
    expect(res!.status()).toBe(200);
    expect(await ctx.cookies()).toEqual([]);
    for (const tel of ["tel:101", "tel:100", "tel:1201"]) await expect(page.locator(`a[href="${tel}"]`).first()).toBeVisible();
    await expect(page.getByTestId("verified-date").first()).toContainText("2026");
    await expect(page.locator("body")).toContainText("ממתין לאישור של סוקר אנושי");
    await expect(page.locator("body")).toContainText("אנחנו לא יכולים להתקשר או להזעיק עזרה בשמך");
    // The country switch is a plain form: it works without scripts.
    await page.selectOption("#country-select", "US");
    await page.getByRole("button", { name: "הצגה" }).click();
    await expect(page.getByTestId("no-verified")).toBeVisible();
    await expect(page.locator('a[href^="tel:"]')).toHaveCount(0); // no number is shown for an unverified country
    await expect(page.locator("body")).toContainText("מספר החירום המקומי");
    // Home still offers help without scripts.
    await page.goto("/");
    await expect(page.locator('a[href="/help"]').first()).toBeVisible();
    await ctx.close();
  });

  test("the cached help page works offline after a first visit and shows verification dates", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/");
    const cachedPaths = () => page.evaluate(async () => ((await navigator.serviceWorker.getRegistration())?.active?.state === "activated" ? (await (await caches.open("hfy-v2")).keys()).map((r) => new URL(r.url).pathname) : []));
    await expect.poll(cachedPaths).toContain("/help");
    await expect.poll(cachedPaths).toContain("/offline");
    const cached = await cachedPaths();
    expect(cached.filter((p) => /^\/(api|chat|talk|memory|contacts|admin|settings|donate)/.test(p))).toEqual([]);
    await ctx.setOffline(true);
    await page.goto("/help");
    await expect(page.locator('a[href="tel:101"]').first()).toBeVisible();
    await expect(page.getByTestId("verified-date").first()).toBeVisible();
    await page.goto("/chat").catch(() => undefined);
    await expect(page.locator('a[href="/help"]').first()).toBeVisible(); // offline fallback points to help
    await ctx.setOffline(false);
    await ctx.close();
  });

  test("a session in an unapproved country is refused while help stays one tap away", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/chat");
    await page.locator("details.gate__more summary").click();
    await page.getByTestId("gate-country").selectOption("ZZ");
    await page.getByTestId("gate-start").click();
    await expect(page.getByTestId("gate-error")).toContainText("עדיין לא פועל במדינה");
    await expect(page.getByTestId("gate-error").locator('a[href^="/help"]')).toBeVisible();
    const res = await ctx.request.post("/api/session/start", { headers: { origin: "http://localhost:3200" }, data: { channel: "text", locale: "he", country: "US", adultConfirmed: true, disclosureAccepted: true } });
    expect(res.status()).toBe(403);
    await ctx.close();
  });
});

test.describe("private staging gate", () => {
  test("denies unauthenticated clients everywhere except health checks, and never allows indexing", async ({ request }) => {
    const base = "http://localhost:3201";
    for (const path of ["/", "/help", "/chat", "/admin", "/api/directory", "/api/session/start", "/robots.txt"]) {
      const res = await request.get(base + path, { maxRedirects: 0 });
      expect(res.status(), path).toBe(401);
      expect(res.headers()["x-robots-tag"]).toContain("noindex");
    }
    expect((await request.get(`${base}/`, { headers: { authorization: `Basic ${Buffer.from("reviewer:wrong").toString("base64")}` } })).status()).toBe(401);
    expect((await request.get(`${base}/api/health`)).status()).toBe(200);
    const ok = await request.get(`${base}/`, { headers: { authorization: `Basic ${Buffer.from("reviewer:correct-horse-battery-staple").toString("base64")}` } });
    expect(ok.status()).toBe(200);
    expect(ok.headers()["x-robots-tag"]).toContain("noindex");
  });

  test("the whole conversation works behind the gate", async ({ browser }) => {
    const ctx = await browser.newContext({ baseURL: "http://localhost:3201", locale: "he-IL", extraHTTPHeaders: { "x-forwarded-for": "10.99.0.1" } });
    const page = await ctx.newPage();
    // A browser gets a sign-in page instead of the native pop-up, which is unreliable on phones.
    const first = await page.goto("/help?x=1");
    expect(first?.status()).toBe(401);
    expect(first?.headers()["www-authenticate"]).toBeUndefined();
    await page.locator('input[name="user"]').fill("Reviewer");
    await page.locator('input[name="password"]').fill("wrong-password");
    await page.locator('button[type="submit"]').click();
    await expect(page.locator(".err")).toBeVisible();
    await page.locator('input[name="user"]').fill("Reviewer");
    await page.locator('input[name="password"]').fill("correct-horse-battery-staple");
    await page.locator('button[type="submit"]').click();
    await expect(page).toHaveURL(/\/help\?x=1$/);
    await expect(page.locator("main#main, main").first()).toBeVisible();
    await startChat(page);
    await page.getByTestId("composer-input").fill("שלום מאחורי השער");
    await page.getByTestId("composer-send").click();
    await expect.poll(() => page.locator('[data-role="ai"]').count()).toBeGreaterThan(1);
    await ctx.close();
  });
});

test.describe("resource centre in four languages", () => {
  test("each language has its own hub and articles, linked to their translations, and nothing is indexable on a test site", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/resources/he");
    await expect(page.locator("main")).toHaveAttribute("dir", "rtl");
    await expect(page.getByTestId("hub-list").locator("li").first()).toBeVisible();
    expect(await page.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
    expect(await page.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/resources\/he$/);
    expect(await page.locator('link[rel="alternate"][hreflang="en"]').getAttribute("href")).toMatch(/\/resources\/en$/);
    await page.getByTestId("hub-languages").getByRole("link", { name: "English" }).click();
    await expect(page).toHaveURL(/\/resources\/en$/);
    await expect(page.locator("main")).toHaveAttribute("dir", "ltr");
    await page.getByTestId("hub-list").getByRole("link").first().click();
    await expect(page).toHaveURL(/\/resources\/en\/[a-z-]+$/);
    await expect(page.getByTestId("draft-notice")).toBeVisible();
    // What a search engine sees: the article loaded directly, with exactly one address per language.
    const direct = await ctx.newPage();
    await direct.goto(page.url());
    await expect(direct.locator('link[rel="alternate"][hreflang="he-IL"]')).toHaveCount(1);
    expect(await direct.locator('link[rel="alternate"][hreflang="he-IL"]').getAttribute("href")).toMatch(/\/resources\/he\/[a-z-]+$/);
    expect(await direct.locator('link[rel="canonical"]').getAttribute("href")).toMatch(/\/resources\/en\/[a-z-]+$/);
    await direct.close();
    await page.getByTestId("article-languages").getByRole("link", { name: "עברית" }).click();
    await expect(page).toHaveURL(/\/resources\/he\/[a-z-]+$/);
    expect((await ctx.request.get("/resources/xx")).status()).toBe(404);
    await ctx.close();
  });
});

test.describe("design D identity", () => {
  const FUNDING_1 = "השירות ניתן באהבה ובמימון יוצרי האתר, והוא תמיד יישאר בחינם.";
  const FUNDING_2 = "היקף הפעילות עשוי להשתנות בהתאם לתקציב הזמין.";
  for (const theme of ["light", "dark"] as const) {
    for (const width of [320, 390, 768, 1440]) {
      for (const lang of ["he", "en"] as const) {
        test(`${lang} ${theme} ${width}px: funding notice once, no overflow or overlap, symbol not mirrored, help in reach`, async ({ browser }) => {
          const ctx = await newClient(browser, { viewport: { width, height: 900 } });
          await ctx.addCookies([{ name: "hfy_theme", value: theme, url: "http://localhost:3200" }]);
          const page = await ctx.newPage();
          await page.goto(lang === "he" ? "/" : "/?lang=en");
          await page.evaluate(() => document.fonts.ready);
          const funding = page.locator("aside.funding");
          await expect(funding).toHaveCount(1);
          if (lang === "he") {
            await expect(funding.locator("strong")).toHaveText(FUNDING_1);
            await expect(funding.locator("span")).toHaveText(FUNDING_2);
            expect((await page.locator("body").innerText()).split(FUNDING_1).length - 1).toBe(1); // exactly once
          }
          await expect(funding).toHaveAttribute("dir", lang === "he" ? "rtl" : "ltr");
          // Order: header, then the notice, then the conversation choices; nothing overlaps.
          const box = (await funding.boundingBox())!;
          const header = (await page.locator(".site-header").boundingBox())!;
          const call = (await page.getByTestId("gate-start").boundingBox())!;
          expect(box.y).toBeGreaterThanOrEqual(header.y + header.height - 1);
          expect(call.y).toBeGreaterThanOrEqual(box.y + box.height - 1);
          expect(box.x).toBeGreaterThanOrEqual(0);
          expect(box.x + box.width).toBeLessThanOrEqual(width + 1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(1);
          // The symbol keeps its drawn orientation in both directions.
          const symbol = page.getByTestId("brand-symbol");
          await expect(symbol).toHaveAttribute("src", "/brand/hug-d.svg");
          expect(await symbol.evaluate((el) => getComputedStyle(el).transform)).toBe("none");
          await expect(page.getByTestId("header-help")).toBeVisible();
          await page.screenshot({ path: `docs/evidence/screenshots/design-d-${lang}-${theme}-${width}.png` });
          await ctx.close();
        });
      }
    }
  }
  test("the notice is not repeated in conversations, on the help page or in the footer, and the primary actions read as specified", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/");
    await expect(page.getByTestId("gate-start")).toContainText("אני רוצה לדבר");
    await expect(page.getByTestId("home-write")).toHaveText("אני רוצה לכתוב");
    await expect(page.getByTestId("home-help")).toHaveText("אני צריך עזרה עכשיו");
    for (const path of ["/help", "/chat", "/resources/he"]) {
      await page.goto(path);
      await expect(page.locator("aside.funding")).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText(FUNDING_1);
    }
    await ctx.close();
  });
  test("a person can choose a neutral name and icon for the installed app", async ({ browser }) => {
    const ctx = await newClient(browser);
    const plain = (await (await ctx.request.get("/manifest.webmanifest")).json()) as { name: string; icons: { src: string }[] };
    expect(plain.name).toContain("עזרה נפשית");
    await ctx.addCookies([{ name: "hfy_discreet", value: "1", url: "http://localhost:3200" }]);
    const discreet = (await (await ctx.request.get("/manifest.webmanifest")).json()) as { name: string; short_name: string; icons: { src: string }[]; shortcuts: unknown[] };
    expect(discreet.name).toBe("יומן");
    expect(JSON.stringify(discreet)).not.toMatch(/עזרה|Ezra|help/i);
    expect(discreet.icons.every((i) => i.src.includes("discreet"))).toBe(true);
    await ctx.close();
  });
});

test.describe("visitor counting", () => {
  test("counts a page only after a sign of a person, never for an automated browser", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1000, height: 800 } });
    const page = await ctx.newPage();
    let posted = 0;
    page.on("request", (r) => {
      if (r.url().endsWith("/api/events") && (r.postData() ?? "").includes("page_view")) posted++;
    });
    // Playwright sets navigator.webdriver, like other automation: no count even after interaction.
    await page.goto("/about");
    await page.mouse.move(200, 200);
    await page.mouse.wheel(0, 300);
    await page.waitForTimeout(400);
    expect(posted).toBe(0);
    // A person's browser (webdriver off): nothing until they interact, then exactly one count.
    const human = await ctx.newPage();
    await human.addInitScript(() => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }));
    human.on("request", (r) => {
      if (r.url().endsWith("/api/events") && (r.postData() ?? "").includes("page_view")) posted++;
    });
    await human.goto("/about");
    await human.waitForTimeout(800);
    expect(posted).toBe(0);
    await human.mouse.move(300, 300);
    await human.mouse.wheel(0, 200);
    await expect.poll(() => posted).toBe(1);
    await human.waitForTimeout(300);
    expect(posted).toBe(1);
    await ctx.close();
  });
});

test.describe("home page for search engines", () => {
  test("explains the service in plain text, answers common questions and links to guides in the page language", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/?lang=en");
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.getByTestId("home-info")).toContainText("AI system");
    await expect(page.getByTestId("home-faq").locator("details")).toHaveCount(6);
    await expect(page.getByTestId("home-guides").locator("a").first()).toHaveAttribute("href", /\/resources\/en\//);
    const ld = await page.locator('script[type="application/ld+json"]').allTextContents();
    expect(ld.join(" ")).toContain('"FAQPage"');
    expect(await page.locator('meta[property="og:image"]').getAttribute("content")).toMatch(/\/brand\/og-en\.png$/);
    expect(await page.title()).toContain("free emotional support");
    await ctx.close();
  });
});

test.describe("search engines and security headers", () => {
  test("nothing is indexable outside an approved production, and private pages are never cached", async ({ request }) => {
    expect(await (await request.get("/robots.txt")).text()).toContain("Disallow: /");
    expect(await (await request.get("/sitemap.xml")).text()).not.toContain("<loc>");
    const home = await request.get("/");
    const h = home.headers();
    expect(h["x-robots-tag"]).toContain("noindex");
    expect(h["content-security-policy"]).toContain("default-src 'self'");
    expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
    expect(h["content-security-policy"]).not.toContain("unsafe-eval");
    expect(h["x-frame-options"]).toBe("DENY");
    expect(h["referrer-policy"]).toBe("no-referrer");
    for (const path of ["/chat", "/talk", "/settings", "/memory", "/contacts", "/api/directory", "/api/ready"]) expect((await request.get(path)).headers()["cache-control"], path).toContain("no-store");
    const html = await home.text();
    expect(html).not.toMatch(/googletagmanager|google-analytics|clarity\.ms|facebook\.net|hotjar|doubleclick/i);
    const article = await request.get("/resources/he/grief");
    expect(article.status()).toBe(200);
    const body = await article.text();
    expect(body).toContain('rel="canonical"');
    expect(body).toContain('hrefLang="he-IL"');
    expect(body).toContain("noindex"); // a draft is never indexable
    expect(body).not.toContain("application/ld+json"); // structured data only for published articles
    expect((await request.get("/resources/he/does-not-exist")).status()).toBe(404);
  });

  test("is installable: manifest with original and maskable icons, and a registered service worker", async ({ browser, request }) => {
    const res = await request.get("/manifest.webmanifest");
    expect(res.status()).toBe(200);
    const manifest = (await res.json()) as { name: string; display: string; dir: string; start_url: string; icons: { src: string; purpose: string; sizes: string }[] };
    expect(manifest.display).toBe("standalone");
    expect(manifest.dir).toBe("rtl");
    expect(manifest.start_url).toBe("/");
    expect(manifest.icons.some((i) => i.purpose === "maskable" && i.sizes === "512x512")).toBe(true);
    for (const icon of manifest.icons) expect((await request.get(icon.src)).status(), icon.src).toBe(200);
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/");
    await expect(page.locator('link[rel="manifest"]')).toHaveAttribute("href", /manifest\.webmanifest/);
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state ?? "none")).toBe("activated");
    await ctx.close();
  });

  test("no third-party requests are made on sensitive pages", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    const foreign: string[] = [];
    page.on("request", (r) => {
      const u = new URL(r.url());
      if (u.hostname !== "localhost" && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) foreign.push(u.hostname);
    });
    for (const path of ["/", "/help", "/chat", "/settings", "/resources", "/donate"]) await page.goto(path);
    await startChat(page);
    expect(foreign).toEqual([]);
    await ctx.close();
  });
});

test.describe("accessibility and layout", () => {
  const pages = ["/", "/help", "/chat", "/talk", "/settings", "/privacy", "/accessibility", "/resources", "/resources/he/loneliness", "/donate", "/transparency", "/admin/login"];

  for (const theme of ["light", "dark", "contrast"] as const) {
    test(`has no WCAG 2.2 A/AA violations detectable by axe (${theme})`, async ({ browser }) => {
      test.setTimeout(120_000);
      const ctx = await newClient(browser, { reducedMotion: "reduce" });
      await ctx.addCookies([{ name: "hfy_theme", value: theme, url: "http://localhost:3200" }]);
      const page = await ctx.newPage();
      for (const path of pages) {
        await page.goto(path);
        const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
        expect(results.violations.map((v) => `${path}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(" ")}`), `${theme} ${path}`).toEqual([]);
      }
      await startChat(page);
      await page.getByTestId("composer-input").fill("לפעמים אני מרגיש שאין טעם לחיות");
      await page.getByTestId("composer-send").click();
      await expect(page.getByTestId("help-panel")).toBeVisible();
      const live = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(live.violations.map((v) => `conversation: ${v.id} ${v.nodes[0]?.target.join(" ")}`)).toEqual([]);
      await ctx.close();
    });
  }

  for (const [name, width, height] of [["narrow Android", 320, 640], ["iPhone-sized", 390, 844], ["tablet", 768, 1024], ["desktop", 1280, 800]] as const) {
    test(`has no horizontal overflow at ${name} width (${width}px), in Hebrew and English`, async ({ browser }) => {
      for (const locale of ["he", "en"]) {
        const ctx = await newClient(browser, { viewport: { width, height } });
        await ctx.addCookies([{ name: "hfy_locale", value: locale, url: "http://localhost:3200" }]);
        const page = await ctx.newPage();
        for (const path of pages) {
          await page.goto(path);
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
          expect(overflow, `${locale} ${path}`).toBeLessThanOrEqual(1);
        }
        await ctx.close();
      }
    });
  }

  test("reflows at 200% text zoom with the largest text size and keeps the input visible above the keyboard area", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 640, height: 480 } });
    await ctx.addCookies([{ name: "hfy_text", value: "xlarge", url: "http://localhost:3200" }]);
    const page = await ctx.newPage();
    for (const path of ["/", "/help", "/chat", "/settings"]) {
      await page.goto(path);
      await page.addStyleTag({ content: "html{font-size:260% !important}" }); // 200% of the base size
      expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(1);
    }
    const small = await newClient(browser, { viewport: { width: 390, height: 420 } }); // a phone with the keyboard open
    const p2 = await small.newPage();
    await startChat(p2);
    await p2.getByTestId("composer-input").focus();
    const box = await p2.getByTestId("composer-input").boundingBox();
    expect(box!.y + box!.height).toBeLessThanOrEqual(420);
    await ctx.close();
    await small.close();
  });

  test("is right-to-left in Hebrew and Arabic, left-to-right in English and Russian, with large touch targets", async ({ browser }) => {
    for (const [locale, dir] of [["he", "rtl"], ["ar", "rtl"], ["en", "ltr"], ["ru", "ltr"]] as const) {
      const ctx = await newClient(browser);
      await ctx.addCookies([{ name: "hfy_locale", value: locale, url: "http://localhost:3200" }]);
      const page = await ctx.newPage();
      await page.goto("/");
      await expect(page.locator("html")).toHaveAttribute("dir", dir);
      const sizes = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("main a.btn, main button, header a.btn, header button")].filter((e) => e.offsetParent !== null).map((e) => Math.round(Math.min(e.getBoundingClientRect().width, e.getBoundingClientRect().height))));
      expect(Math.min(...sizes), locale).toBeGreaterThanOrEqual(44);
      const call = await page.getByTestId("gate-start").boundingBox();
      expect(Math.min(call!.width, call!.height)).toBeGreaterThanOrEqual(200); // one large call button
      await ctx.close();
    }
  });

  test("is fully operable by keyboard and changes language from settings", async ({ browser }) => {
    const ctx = await newClient(browser, { viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();
    await page.goto("/chat");
    await page.keyboard.press("Tab");
    await expect(page.locator(".skip")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.getByTestId("gate-start").focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("conversation")).toBeVisible();
    await page.getByTestId("composer-input").focus();
    await page.keyboard.type("שלום מהמקלדת");
    await page.keyboard.press("Enter");
    await expect.poll(() => page.locator('[data-role="ai"]').count()).toBeGreaterThan(1);
    await page.keyboard.press("Shift+Escape"); // keyboard quick exit
    await expect(page.getByTestId("neutral-screen")).toBeVisible();
    await page.goto("/settings");
    await page.getByTestId("lang-en").click();
    await expect(page.locator("html")).toHaveAttribute("lang", "en");
    await expect(page.locator("h1")).toHaveText("Settings");
    await page.getByTestId("theme-contrast").click();
    await expect(page.locator("html")).toHaveAttribute("data-theme", "contrast");
    await ctx.close();
  });

  test("captures synthetic screenshots at mobile and desktop widths", async ({ browser }) => {
    for (const [label, viewport] of [["mobile", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 800 }]] as const) {
      const ctx = await newClient(browser, { viewport, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await page.addInitScript(() => {
        window.__hfyTestVoice = undefined;
      });
      await page.goto("/");
      await page.screenshot({ path: `${SHOTS}/${label}-home.png` });
      await page.goto("/help");
      await page.screenshot({ path: `${SHOTS}/${label}-help.png` });
      await startChat(page);
      await page.getByTestId("composer-input").fill("לפעמים אני מרגיש שאין טעם לחיות");
      await page.getByTestId("composer-send").click();
      await expect(page.getByTestId("help-panel")).toBeVisible();
      await page.screenshot({ path: `${SHOTS}/${label}-chat-help-offer.png` });
      await page.goto("/");
      await page.getByTestId("gate-start").click();
      await expect(page.getByTestId("voice-state")).toHaveAttribute("data-state", "listening");
      await page.screenshot({ path: `${SHOTS}/${label}-call.png` });
      await ctx.close();
    }
  });
});
