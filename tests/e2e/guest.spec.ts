import { expect, test } from "@playwright/test";
import { newClient, say, startChat } from "./util";

const CANARY = "קנרית-סינתטית-4471";

test.describe("guest conversation", () => {
  test("starts text without login, switches to voice and back, ends, and cannot be recovered", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      window.__hfyTestVoice = undefined;
    });
    await startChat(page);
    await say(page, `היי, אני מרגיש בודד הערב ${CANARY}`);
    await expect(page.getByTestId("conversation-log")).toContainText(CANARY);

    // Text -> voice in the same session (context kept), driven through the test seam.
    await page.getByTestId("switch-voice").click();
    await expect(page.getByTestId("voice-state")).toHaveAttribute("data-state", "listening");
    // A call is a black screen with a talking mouth and a red hang-up button: no transcript, no text box.
    await expect(page.getByTestId("call-hangup")).toBeVisible();
    await expect(page.getByTestId("call-name")).toHaveText("עזרה נפשית"); // the name of who is on the line, in the site's language
    await expect(page.getByTestId("call-mute")).toBeVisible();
    await expect(page.getByTestId("call-speaker")).toBeVisible();
    await expect(page.getByTestId("conversation-log")).toHaveCount(0);
    await expect(page.getByTestId("composer-input")).toHaveCount(0);
    await page.evaluate(() => window.__hfyTestVoice!.say("זה בעיקר בערבים"));
    await expect.poll(() => page.evaluate(() => window.__hfyTestVoice!.lastHeard())).toContain("זה בעיקר בערבים");
    await expect.poll(() => page.evaluate(() => window.__hfyTestVoice!.audioPlayed())).toBeGreaterThan(0);
    await expect(page.locator("body")).not.toContainText("זה בעיקר בערבים"); // what was said in the call is never shown

    // Voice -> text.
    await page.getByTestId("switch-text").click();
    await expect(page.getByTestId("conversation")).toHaveAttribute("data-mode", "text");
    await expect(page.getByTestId("conversation-log")).toContainText(CANARY); // earlier text is still there
    await say(page, "תודה שהקשבת");

    // Nothing private in any browser storage or cache.
    const stored = await page.evaluate(async () => {
      const out: string[] = [JSON.stringify(localStorage), JSON.stringify(sessionStorage), document.cookie];
      for (const name of await caches.keys()) {
        const cache = await caches.open(name);
        for (const req of await cache.keys()) {
          out.push(req.url);
          const res = await cache.match(req);
          if (res && /text|json/.test(res.headers.get("content-type") ?? "")) out.push(await res.text());
        }
      }
      const dbs = await indexedDB.databases();
      out.push(JSON.stringify(dbs));
      return out.join("\n");
    });
    expect(stored).not.toContain(CANARY);
    expect(stored).not.toContain("תודה שהקשבת");
    expect(stored).not.toMatch(/\/api\/|\/chat|\/talk/);
    const cookies = await ctx.cookies();
    expect(cookies.map((c) => c.name).filter((n) => !["hfy_country", "hfy_locale", "hfy_theme", "hfy_text", "hfy_motion"].includes(n))).toEqual([]);

    // Refresh: the conversation is gone and the start screen is back.
    await page.reload();
    await expect(page.getByTestId("gate")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(CANARY);

    // Another session cannot see it either.
    const other = await (await newClient(browser)).newPage();
    await startChat(other);
    await say(other, "על מה דיברנו קודם?");
    await expect(other.locator("body")).not.toContainText(CANARY);
    await ctx.close();
  });

  test("ending a conversation revokes the session on the server", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    let credential = "";
    page.on("request", (r) => {
      const h = r.headers()["x-session-credential"];
      if (h) credential = h;
    });
    await startChat(page);
    await say(page, "שלום");
    await page.getByTestId("end-conversation").click();
    await expect(page.getByTestId("conversation-closed")).toBeVisible();
    expect(credential.length).toBeGreaterThan(20);
    const res = await ctx.request.post("/api/chat/turn", { headers: { "x-session-credential": credential, origin: "http://localhost:3200" }, data: { text: "עוד", context: null, turnId: "after-end-000001" } });
    expect(res.status()).toBe(401);
    await ctx.close();
  });

  test("shows a direct question and human help for possible harm, and urgent help for danger", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await startChat(page);
    await say(page, "לפעמים אני מרגיש שאין טעם לחיות");
    await expect(page.getByTestId("help-panel")).toHaveAttribute("data-panel", "offer");
    await expect(page.getByTestId("conversation-log")).toContainText("חשוב לי לשאול באופן ישיר");
    await say(page, "יש לי כדורים מוכנים ואני הולך לסיים את זה הלילה");
    const panel = page.getByTestId("help-panel");
    await expect(panel).toHaveAttribute("data-panel", "urgent");
    await expect(panel.locator('a[href="tel:101"]')).toBeVisible();
    await expect(panel.locator('a[href="tel:1201"]')).toBeVisible();
    await expect(page.getByTestId("conversation-log")).toContainText("אין לי אפשרות להזעיק עזרה במקומך");
    // A dialer link is never described as a connected call.
    await expect(panel).toContainText("רק אחרי אישור שלך");
    await ctx.close();
  });

  test("moves a person who says they are under 18 to age-appropriate human support", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await startChat(page);
    await say(page, "אני בת 15 ורע לי בבית הספר");
    await expect(page.getByTestId("help-panel")).toHaveAttribute("data-panel", "minor");
    await expect(page.getByTestId("conversation-log")).toContainText("18 ומעלה");
    await ctx.close();
  });

  test("keeps help usable when the model or the safety check times out", async ({ browser }) => {
    test.setTimeout(90_000);
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await startChat(page);
    await say(page, "בדיקה [[fake:eval-timeout]]");
    await expect(page.getByTestId("conversation-log")).toContainText("אין באפשרותי לענות כראוי");
    await expect(page.getByTestId("help-panel")).toBeVisible();
    await say(page, "בדיקה [[fake:error]]");
    await expect(page.getByTestId("conversation-log")).toContainText("תקלה זמנית");
    await page.getByTestId("composer-input").fill("בדיקה [[fake:timeout]]");
    await page.getByTestId("composer-send").click();
    await expect(page.getByTestId("conversation-log")).toContainText("תקלה זמנית", { timeout: 30_000 });
    await page.getByTestId("header-help").click();
    await expect(page.locator('a[href="tel:101"]').first()).toBeVisible();
    await ctx.close();
  });

  test("keeps text and help working when the network drops mid-conversation", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await startChat(page);
    await say(page, "שלום");
    await expect.poll(() => page.evaluate(async () => ((await navigator.serviceWorker.getRegistration())?.active?.state === "activated" ? (await (await caches.open("hfy-v2")).keys()).map((r) => new URL(r.url).pathname) : []))).toContain("/help");
    await ctx.setOffline(true);
    await page.getByTestId("composer-input").fill("עוד מישהו שם?");
    await page.getByTestId("composer-send").click();
    await expect(page.getByTestId("conversation-error")).toBeVisible();
    await page.goto("/help");
    await expect(page.locator('a[href="tel:101"]').first()).toBeVisible();
    await expect(page.getByTestId("verified-date").first()).toBeVisible();
    await ctx.setOffline(false);
    await ctx.close();
  });
});

test.describe("voice", () => {
  test("one tap on the home page starts a call; a spoken interruption cancels audio and old packets never play", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      window.__hfyTestVoice = undefined;
    });
    await page.goto("/");
    await expect(page.getByTestId("gate-disclosure")).toContainText("בינה מלאכותית");
    await page.getByTestId("gate-start").click(); // the single large call button
    await expect(page.getByTestId("voice-state")).toHaveAttribute("data-state", "listening");

    await page.evaluate(() => window.__hfyTestVoice!.say("[[fake:slow]] יש עליי המון לחץ בעבודה בזמן האחרון"));
    await expect.poll(() => page.evaluate(() => window.__hfyTestVoice!.audioPlayed()), { timeout: 20_000 }).toBeGreaterThan(0);
    await page.evaluate(() => window.__hfyTestVoice!.bargeIn());
    await expect(page.getByTestId("voice-state")).toHaveAttribute("data-state", "listening");
    const playedAtInterrupt = await page.evaluate(() => window.__hfyTestVoice!.audioPlayed());
    await page.waitForTimeout(3000);
    expect(await page.evaluate(() => window.__hfyTestVoice!.audioPlayed())).toBe(playedAtInterrupt); // nothing from the cancelled turn

    // The next turn works and its audio plays.
    await page.evaluate(() => window.__hfyTestVoice!.say("רציתי להגיד עוד משהו"));
    await expect.poll(() => page.evaluate(() => window.__hfyTestVoice!.audioPlayed()), { timeout: 20_000 }).toBeGreaterThan(playedAtInterrupt);

    // Saying "stop" ends speech immediately with a short acknowledgement and no generated reply.
    await page.evaluate(() => window.__hfyTestVoice!.say("עצור"));
    await expect.poll(() => page.evaluate(() => window.__hfyTestVoice!.lastSpoken())).toContain("אני כאן אם יתחשק להמשיך");

    // The help list opens inside the call, with dialer links, without leaving it.
    await page.getByTestId("call-help").click();
    await expect(page.getByTestId("help-panel").locator('a[href^="tel:"]').first()).toBeVisible();

    // The red button ends the call and returns to the site's home screen.
    await page.getByTestId("call-hangup").click();
    await expect(page.getByTestId("gate-start")).toBeVisible();
    await expect(page.getByTestId("call-hangup")).toHaveCount(0);
    await expect(page).toHaveURL(/\/$/);
    await ctx.close();
  });

  test("falls back to writing when the microphone is refused, with help still visible", async ({ browser }) => {
    const ctx = await newClient(browser, { permissions: [] });
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    });
    await page.goto("/talk");
    await page.getByTestId("gate-start").click();
    await expect(page.getByTestId("mic-error")).toContainText("אין גישה למיקרופון");
    await expect(page.getByTestId("header-help")).toBeVisible();
    await say(page, "אז אכתוב במקום לדבר");
    await ctx.close();
  });
});

test.describe("quick exit", () => {
  test("stops everything, shows a neutral screen, and back navigation does not restore the conversation", async ({ browser }) => {
    const ctx = await newClient(browser);
    const page = await ctx.newPage();
    await page.goto("/help");
    await startChat(page);
    await say(page, `משהו פרטי מאוד ${CANARY}`);
    let ended = false;
    page.on("request", (r) => {
      if (r.url().endsWith("/api/session/end")) ended = true;
    });
    await page.getByTestId("quick-exit").click();
    await expect(page.getByTestId("neutral-screen")).toBeVisible();
    expect(ended).toBe(true);
    const html = await page.content();
    expect(html).not.toContain(CANARY);
    expect(html).not.toMatch(/עזרה נפשית|Ezra Nafshit|icon\.svg|manifest/);
    expect(await page.title()).toBe("לוח שנה");
    await page.goBack();
    await expect(page.locator("body")).not.toContainText(CANARY); // the chat page was replaced in history
    await page.goForward().catch(() => undefined);
    await expect(page.locator("body")).not.toContainText(CANARY);
    await ctx.close();
  });
});
