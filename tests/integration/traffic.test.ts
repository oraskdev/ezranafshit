import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as events } from "@/app/api/events/route";
import { classifySource, looksAutomated, normalizePath, recordPageView, trafficReport } from "@/reporting/traffic";
import { createWorld, dumpAllText, jsonRequest, type World } from "../helpers";

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(async () => world.close());

const UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36";
const view = (over: Partial<Parameters<typeof recordPageView>[0]>, at: Date) => recordPageView({ path: "/", locale: "he", ownHost: "example.org", address: "203.0.113.10", userAgent: UA, ...over }, at);

describe("first-party traffic counts", () => {
  it("keeps public paths, collapses private screens and never keeps a query string", () => {
    expect(normalizePath("/")).toBe("/");
    expect(normalizePath("/help?country=IL#top")).toBe("/help");
    expect(normalizePath("/resources/ar/sleep/")).toBe("/resources/ar/sleep");
    expect(normalizePath("/chat")).toBe("(conversation)");
    expect(normalizePath("/talk?x=secret")).toBe("(conversation)");
    expect(normalizePath("/memory")).toBe("(other)");
    expect(normalizePath("/resources/he/<script>")).toBe("(other)");
    expect(normalizePath("/admin/finance")).toBe("(admin)");
  });
  it("names where a visit came from using only the referring host or a campaign tag", () => {
    const own = "example.org";
    expect(classifySource({ referrerHost: "", ownHost: own })).toBe("direct");
    expect(classifySource({ referrerHost: "www.google.co.il", ownHost: own })).toBe("google");
    expect(classifySource({ referrerHost: "www.bing.com", ownHost: own })).toBe("bing");
    expect(classifySource({ referrerHost: "chatgpt.com", ownHost: own })).toBe("chatgpt");
    expect(classifySource({ referrerHost: "", utmSource: "chatgpt.com", ownHost: own })).toBe("chatgpt");
    expect(classifySource({ referrerHost: "gemini.google.com", ownHost: own })).toBe("gemini");
    expect(classifySource({ referrerHost: "l.facebook.com", ownHost: own })).toBe("facebook");
    expect(classifySource({ referrerHost: "www.example.org", ownHost: own })).toBe("internal");
    expect(classifySource({ referrerHost: "news.example.com", ownHost: own })).toBe("site:news.example.com");
    expect(classifySource({ referrerHost: "", utmSource: "newsletter_dec", ownHost: own })).toBe("campaign:newsletter_dec");
    expect(classifySource({ referrerHost: "evil host/with path?x=1", ownHost: own })).toBe("other");
    expect(looksAutomated("Googlebot/2.1")).toBe(true);
    expect(looksAutomated(null)).toBe(true);
    expect(looksAutomated(UA)).toBe(false);
    for (const ua of [
      "Mozilla/5.0 (compatible; Google-InspectionTool/1.0;)",
      "Mozilla/5.0 (compatible; GoogleOther)",
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ChatGPT-User/1.0; +https://openai.com/bot)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36",
      "Mozilla/5.0 (compatible; Yeti/1.1; +https://naver.me/spd)",
      "Mozilla/5.0 (compatible; PetalBot;+https://webmaster.petalsearch.com/site/petalbot)",
      "facebookexternalhit/1.1",
      "WhatsApp/2.23.20.0",
    ])
      expect(looksAutomated(ua), ua).toBe(true);
    for (const ua of [UA, "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"]) expect(looksAutomated(ua), ua).toBe(false);
  });
  it("counts a visitor once a day, every view, and stores totals only", async () => {
    const day1 = new Date("2026-12-10T09:00:00Z");
    const day2 = new Date("2026-12-11T09:00:00Z");
    expect(await view({ referrerHost: "www.google.com" }, day1)).toEqual({ counted: true, newVisitor: true });
    expect(await view({ path: "/help", referrerHost: "example.org" }, day1)).toEqual({ counted: true, newVisitor: false });
    expect(await view({ path: "/resources/he/sleep", referrerHost: "example.org" }, day1)).toMatchObject({ newVisitor: false });
    expect(await view({ address: "203.0.113.99", referrerHost: "chatgpt.com", locale: "en" }, day1)).toMatchObject({ newVisitor: true });
    expect(await view({ userAgent: "Googlebot/2.1" }, day1)).toEqual({ counted: false, newVisitor: false }); // crawlers are not visitors
    expect(await view({ path: "/admin/finance" }, day1)).toMatchObject({ counted: false });
    expect(await view({ referrerHost: "" }, day2)).toMatchObject({ newVisitor: true }); // a new day, counted again
    const r = await trafficReport(7, new Date("2026-12-11T12:00:00Z"));
    expect(r.totals).toEqual({ views: 5, visitors: 3 });
    expect(r.today).toEqual({ views: 1, visitors: 1 });
    expect(r.series.length).toBe(7);
    expect(r.series.at(-2)).toEqual({ day: "2026-12-10", views: 4, visitors: 2 });
    // Sources describe how visits arrived; moves inside the site are not a source.
    expect(r.bySource.map((s) => s.source).sort()).toEqual(["chatgpt", "direct", "google"]);
    expect(r.bySource.find((s) => s.source === "chatgpt")).toMatchObject({ views: 1, visitors: 1 });
    expect(r.byPage.find((p) => p.path === "/")!.views).toBe(3);
    expect(r.byLocale.find((l) => l.locale === "en")).toMatchObject({ views: 1 });
    // Nothing that identifies a browser reaches the database.
    const dump = await dumpAllText(world.db);
    expect(dump).not.toContain("203.0.113.10");
    expect(dump).not.toContain("Android 14");
    const cols = await world.db.query<{ column_name: string }>("SELECT column_name FROM information_schema.columns WHERE table_name = 'traffic_daily' ORDER BY 1");
    expect(cols.rows.map((c) => c.column_name)).toEqual(["day", "locale", "path", "source", "views", "visitors"]);
  });
  it("accepts a page view through the public events endpoint and ignores malformed ones", async () => {
    const ok = await events(jsonRequest("/api/events", { type: "page_view", path: "/about", ref: "www.bing.com", language: "ru" }, { "user-agent": UA, "x-forwarded-for": "198.51.100.77" }));
    expect(ok.status).toBe(200);
    const row = await world.db.query<{ views: number; visitors: number }>("SELECT views, visitors FROM traffic_daily WHERE path = '/about' AND source = 'bing' AND locale = 'ru'");
    expect(row.rows[0]).toMatchObject({ views: 1, visitors: 1 });
    expect((await events(jsonRequest("/api/events", { type: "page_view" }, { "user-agent": UA }))).status).toBe(400);
    // A browser that signed in to the admin console is never counted.
    const before = (await world.db.query<{ v: number }>("SELECT COALESCE(SUM(views),0)::int AS v FROM traffic_daily")).rows[0]!.v;
    for (const cookie of ["hfy_admin=sometoken", "hfy_nocount=1"])
      expect((await events(jsonRequest("/api/events", { type: "page_view", path: "/help", language: "he" }, { "user-agent": UA, "x-forwarded-for": "198.51.100.78", cookie }))).status).toBe(200);
    expect((await world.db.query<{ v: number }>("SELECT COALESCE(SUM(views),0)::int AS v FROM traffic_daily")).rows[0]!.v).toBe(before);
    expect((await events(jsonRequest("/api/events", { type: "help_click", language: "he" }, { "user-agent": UA }))).status).toBe(200);
  });
});
