import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { EnvError, validateEnv } from "@/config/env";
import { proxy } from "@/proxy";
import { indexingAllowed, publicPilot } from "@/content/seo";
import { createWorld, reconfigure, type World } from "../helpers";

/** The public pilot: a staging deployment opened to everyone and to search engines, on the owner's decision. */
const PILOT = {
  APP_ENV: "staging",
  PUBLIC_PILOT: "true",
  ALLOW_INDEXING: "true",
  APP_BASE_URL: "https://example.org",
  DATABASE_URL: "postgres://u:p@db/x",
  SESSION_SECRET: "s".repeat(48),
  FIELD_ENCRYPTION_KEYS: `k1:${Buffer.alloc(32, 3).toString("base64")}`,
  LLM_PROVIDER: "openai",
  SAFETY_EVAL_PROVIDER: "openai",
  STT_PROVIDER: "openai",
  TTS_PROVIDER: "openai",
  OPENAI_API_KEY: "test-key",
  OPENAI_CHAT_MODEL: "m",
  OPENAI_STT_MODEL: "m",
  OPENAI_TTS_MODEL: "m",
};

let world: World;
beforeAll(async () => {
  world = await createWorld();
});
afterAll(async () => world.close());

describe("public pilot settings", () => {
  it("is accepted only on staging, with real providers, and needs no sign-in gate", () => {
    expect(validateEnv(PILOT).PUBLIC_PILOT).toBe(true);
    expect(() => validateEnv({ ...PILOT, LLM_PROVIDER: "fake" })).toThrow(EnvError);
    expect(() => validateEnv({ ...PILOT, SAFETY_EVAL_PROVIDER: "none" })).toThrow(EnvError);
    expect(() => validateEnv({ ...PILOT, APP_ENV: "production", REDIS_URL: "redis://x:6379" })).toThrow(/PUBLIC_PILOT/);
    // A private staging site still needs its gate and may not be indexed.
    expect(() => validateEnv({ ...PILOT, PUBLIC_PILOT: "false" })).toThrow(/STAGING_BASIC_AUTH/);
    expect(() => validateEnv({ ...PILOT, PUBLIC_PILOT: "false", STAGING_BASIC_AUTH: "reviewer:correct-horse-battery" })).toThrow(/ALLOW_INDEXING/);
  });
});

describe("public pilot behaviour", () => {
  const saved = { ...process.env };
  afterEach(() => {
    for (const k of ["APP_ENV", "PUBLIC_PILOT", "ALLOW_INDEXING", "STAGING_BASIC_AUTH"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    reconfigure({});
  });
  const edge = (url: string, headers: Record<string, string> = {}) => proxy(new NextRequest(url, { headers }));

  it("opens every page without a gate, lets public pages be indexed and keeps private screens closed", async () => {
    Object.assign(process.env, { APP_ENV: "staging", PUBLIC_PILOT: "true", ALLOW_INDEXING: "true", STAGING_BASIC_AUTH: "reviewer:correct-horse-battery" });
    const home = await edge("https://example.org/", { accept: "text/html" });
    expect(home.status).toBe(200);
    expect(home.headers.get("x-robots-tag")).toBeNull();
    const chat = await edge("https://example.org/chat", { accept: "text/html" });
    expect(chat.status).toBe(200);
    expect(chat.headers.get("x-robots-tag")).toContain("noindex");
    expect(chat.headers.get("cache-control")).toContain("no-store");
    // Without the pilot the same deployment is gated again.
    process.env.PUBLIC_PILOT = "false";
    expect((await edge("https://example.org/", { accept: "text/html" })).status).toBe(401);
  });
  it("gives each language its own address: an article's language or ?lang= wins over a saved choice", async () => {
    Object.assign(process.env, { APP_ENV: "staging", PUBLIC_PILOT: "true", ALLOW_INDEXING: "true" });
    const lang = (res: Response) => res.headers.get("x-middleware-request-x-lang");
    expect(lang(await edge("https://example.org/resources/ar/anger"))).toBe("ar");
    expect(lang(await edge("https://example.org/help?lang=ru"))).toBe("ru");
    expect(lang(await edge("https://example.org/help?lang=xx"))).toBeNull();
    expect(lang(await edge("https://example.org/help", { "x-lang": "en" }))).toBeNull(); // a client cannot set it itself
  });
  it("lists every readable page in every language in the sitemap, with language alternates, and opens robots", async () => {
    reconfigure(PILOT);
    expect(publicPilot()).toBe(true);
    expect(indexingAllowed()).toBe(true);
    const { default: sitemap } = await import("@/app/sitemap");
    const { default: robots } = await import("@/app/robots");
    const map = await sitemap();
    const urls = map.map((e) => e.url);
    expect(urls).toContain("https://example.org"); // written as in the home page's own canonical link
    expect(urls).toContain("https://example.org/?lang=en");
    // A page that is not written in Arabic or Russian is not offered in those languages.
    expect(urls).toContain("https://example.org/about?lang=en");
    expect(urls).not.toContain("https://example.org/about?lang=ar");
    expect(urls).toContain("https://example.org/help?lang=ar");
    expect(urls).toContain("https://example.org/resources/ru");
    expect(urls.filter((u) => /\/resources\/(he|en|ar|ru)\/[a-z-]+$/.test(u)).length).toBeGreaterThanOrEqual(80);
    expect(urls.some((u) => /\/(chat|talk|admin|memory|api)\b/.test(u))).toBe(false);
    const art = map.find((e) => e.url === "https://example.org/resources/he/stress")!;
    expect(art.alternates?.languages).toMatchObject({ "he-IL": "https://example.org/resources/he/stress", en: "https://example.org/resources/en/stress", ar: "https://example.org/resources/ar/stress", ru: "https://example.org/resources/ru/stress", "x-default": "https://example.org/resources/he/stress" });
    const r = robots();
    expect(JSON.stringify(r.rules)).toContain("/resources");
    expect(r.sitemap).toBe("https://example.org/sitemap.xml");
  });
  it("still keeps a private staging site out of search", async () => {
    reconfigure({});
    expect(indexingAllowed()).toBe(false);
    const { default: sitemap } = await import("@/app/sitemap");
    expect(await sitemap()).toEqual([]);
  });
});
