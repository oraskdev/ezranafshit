import { describe, expect, it } from "vitest";
import { ARTICLE_TRANSITIONS, isPublic, loadArticles, parseBody, parseInline } from "@/content/articles";
import { pageCopy } from "@/content/pages";
import { hubLocales, indexingAllowed, languageAlternates, metaDescription, pageLocales, seoTitle } from "@/content/seo";
import { COUNTRY_PACKS, allowedPhonesFor, countryActivation, effectiveResources, isStale } from "@/countries";
import { LOCALES, LOCALE_META, catalogFor, missingKeys, translate } from "@/i18n";
import { he } from "@/i18n/catalogs/he";
import { en } from "@/i18n/catalogs/en";
import { extractPhoneLike, screenOutput, splitSentences } from "@/safety/output";
import { allReviewedResponses } from "@/safety/responses";
import { setEnvForTests } from "@/config/env";

setEnvForTests({});
const TOPICS = ["loneliness", "emotional-wellbeing", "stress", "relationships", "grief", "sleep", "social-isolation", "helping-a-friend", "professional-help", "family-challenges"];
const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort().join(",");

describe("translation catalogs", () => {
  it("Hebrew and English are complete with identical placeholders", () => {
    expect(missingKeys("he")).toEqual([]);
    expect(missingKeys("en")).toEqual([]);
    for (const key of Object.keys(he) as (keyof typeof he)[]) expect(placeholders(en[key]), key).toBe(placeholders(he[key]));
  });
  it("falls back to English for a missing key and never shows a raw key", () => {
    for (const locale of LOCALES) {
      const catalog = catalogFor(locale);
      for (const key of Object.keys(he) as (keyof typeof he)[]) {
        expect(catalog[key], `${locale}:${key}`).toBeTruthy();
        expect(catalog[key]).not.toBe(key);
      }
    }
  });
  it("substitutes the brand from the single brand configuration", () => {
    expect(translate("he", "meta.title")).not.toContain("{brand}");
    expect(translate("en", "chat.ai")).toContain("AI");
    expect(translate("he", "chat.expiryWarning", { minutes: 4 })).toContain("4");
  });
  it("declares direction and review status for every locale", () => {
    expect(LOCALE_META.he.dir).toBe("rtl");
    expect(LOCALE_META.ar.dir).toBe("rtl");
    expect(LOCALE_META.ru.dir).toBe("ltr");
    expect(LOCALE_META.ar.review).toBe("machine_draft_pending_human_review");
    expect(LOCALE_META.ru.review).toBe("machine_draft_pending_human_review");
  });
  it("states plainly that this is an AI that cannot summon help", () => {
    expect(he["gate.disclosure"]).toContain("בינה מלאכותית");
    expect(he["gate.disclosure"]).toContain("להזעיק עזרה");
    expect(en["gate.disclosure"]).toMatch(/AI system/);
    expect(en["help.notMonitored"]).toMatch(/not monitored/);
  });
});

describe("resource-centre drafts", () => {
  const articles = loadArticles();
  const slugsOf = (locale: string) => articles.filter((a) => a.locale === locale).map((a) => a.slug);
  it("has a substantive, sourced draft for every required topic in Hebrew, and for every listed article in any language", () => {
    for (const topic of TOPICS) expect(slugsOf("he"), topic).toContain(topic);
    expect(articles.length).toBeGreaterThanOrEqual(TOPICS.length);
    for (const a of articles) {
      const id = `${a.locale}/${a.slug}`;
      expect(["he", "en", "ar", "ru"], id).toContain(a.locale);
      expect(a.slug, id).toMatch(/^[a-z0-9-]{1,60}$/);
      expect(a.body.split(/\s+/).length, id).toBeGreaterThan(450);
      expect(a.sources.length, id).toBeGreaterThanOrEqual(3);
      for (const s of a.sources) expect(s.url, id).toMatch(/^https:\/\//);
      expect(a.revisedAt, id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(a.title.length, id).toBeGreaterThan(5);
      expect(a.summary.length, id).toBeGreaterThan(40);
    }
    // No two files claim the same address.
    const ids = articles.map((a) => `${a.locale}/${a.slug}`);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("offers a translation only of an article that exists in Hebrew, in the reader's own script", () => {
    const script: Record<string, RegExp> = { he: /[\u05D0-\u05EA]/g, ar: /[\u0621-\u064A]/g, ru: /[\u0430-\u044F\u0451]/gi, en: /[a-z]/gi };
    for (const a of articles) {
      const id = `${a.locale}/${a.slug}`;
      expect(slugsOf("he"), id).toContain(a.slug);
      const letters = (a.body.match(/\p{L}/gu) ?? []).length;
      expect((a.body.match(script[a.locale]!) ?? []).length / letters, id).toBeGreaterThan(0.8);
    }
  });
  it("keeps every draft unreviewed, unattributed to invented people, and free of phone numbers", () => {
    for (const a of articles) {
      const id = `${a.locale}/${a.slug}`;
      expect(a.status, id).toBe("draft");
      expect(a.reviewer, id).toBeNull();
      expect(extractPhoneLike(a.body), id).toEqual([]);
      expect(a.body, id).not.toMatch(/<[a-z!/]/i);
      expect(a.body, id).toContain("](/help)");
      // Related articles and internal links stay inside the same language and point at real articles.
      for (const rel of a.related) expect(slugsOf(a.locale), `${id} -> ${rel}`).toContain(rel);
      for (const m of a.body.matchAll(/\]\(\/resources\/([a-z]{2})\/([a-z0-9-]+)\)/g)) {
        expect(m[1], `${id} link`).toBe(a.locale);
        expect(slugsOf(a.locale), `${id} -> ${m[2]}`).toContain(m[2]);
      }
    }
  });
  it("only publishes published articles in production and never withdrawn ones", () => {
    expect(isPublic({ status: "draft" }, "production")).toBe(false);
    expect(isPublic({ status: "approved" }, "production")).toBe(false);
    expect(isPublic({ status: "published" }, "production")).toBe(true);
    expect(isPublic({ status: "draft" }, "staging")).toBe(true);
    expect(isPublic({ status: "withdrawn" }, "staging")).toBe(false);
    expect(ARTICLE_TRANSITIONS.draft).toEqual(["in_review"]);
    expect(ARTICLE_TRANSITIONS.published).toEqual(["withdrawn"]);
  });
  it("renders a safe Markdown subset with no raw HTML or scripted links", () => {
    const blocks = parseBody("## כותרת\n\nפסקה עם **הדגשה** ו[קישור](/help).\n\n- אחד\n- שניים\n\n1. א\n2. ב\n\n<script>alert(1)</script>");
    expect(blocks.map((b) => b.t)).toEqual(["h2", "p", "ul", "ol", "p"]);
    expect(parseInline("[x](javascript:alert(1))")).toEqual([{ t: "text", v: "[x](javascript:alert(1))" }]);
    expect(parseInline("[ok](https://who.int/a)")[0]).toMatchObject({ t: "link", href: "https://who.int/a" });
  });
  it("has reviewed-language page copy for Hebrew and English and a marked fallback otherwise", () => {
    for (const page of ["privacy", "about", "accessibility"] as const) {
      expect(pageCopy(page, "he").fallback).toBe(false);
      expect(pageCopy(page, "en").fallback).toBe(false);
      expect(pageCopy(page, "he").copy.sections.length).toBeGreaterThan(2);
    }
    // Why an AI: written in all four languages, honest about what is kept and about not replacing human help.
    for (const locale of ["he", "en", "ar", "ru"] as const) {
      const { copy, fallback } = pageCopy("whyAi", locale);
      expect(fallback, locale).toBe(false);
      const all = [copy.intro, copy.draftNotice, ...copy.sections.flatMap((x) => x.paragraphs)].join(" ");
      expect(extractPhoneLike(all), locale).toEqual([]);
      expect(all, locale).toMatch(/30/); // the provider's retention is stated, not hidden
    }
    expect(pageCopy("whyAi", "he").copy.sections.map((x) => x.paragraphs.join(" ")).join(" ")).toContain("לא כאן במקום ער״ן");
    const privacy = pageCopy("privacy", "he").copy.sections.map((s) => s.paragraphs.join(" ")).join(" ");
    expect(privacy).not.toMatch(/אנונימי(?:ות)? מוחלט(?:ת)? מובטח/);
    expect(pageCopy("privacy", "he").copy.intro).toContain("איננו מבטיחים");
  });
});

describe("search visibility", () => {
  it("builds language alternates with Hebrew as the default version", () => {
    expect(languageAlternates([{ locale: "en", path: "/resources/en/sleep" }, { locale: "he", path: "/resources/he/sleep" }, { locale: "ar", path: "/resources/ar/sleep" }])).toEqual({
      en: "/resources/en/sleep",
      "he-IL": "/resources/he/sleep",
      ar: "/resources/ar/sleep",
      "x-default": "/resources/he/sleep",
    });
    expect(languageAlternates([{ locale: "ru", path: "/resources/ru" }])["x-default"]).toBe("/resources/ru");
    expect(languageAlternates([{ locale: "xx", path: "/nope" }])).toEqual({ "x-default": "/nope" });
  });
  it("keeps titles and descriptions within search-result lengths and lists only real translations", () => {
    const long = "word ".repeat(60).trim();
    const d = metaDescription(long);
    expect(d.length).toBeLessThanOrEqual(158);
    expect(d.endsWith("…")).toBe(true);
    expect(metaDescription("  short   text ")).toBe("short text");
    expect(seoTitle("A short title", "Ezra Nafshit")).toBe("A short title");
    expect(seoTitle("A very long article title that already fills the whole result line", "Ezra Nafshit")).toEqual({ absolute: "A very long article title that already fills the whole result line" });
    expect(pageLocales("/about", ["he", "ar", "ru", "en"])).toEqual(["he", "en"]);
    expect(pageLocales("/why-ai", ["he", "ar", "ru", "en"])).toEqual(["he", "ar", "ru", "en"]);
  });
  it("lists a language hub only for a language that has readable articles, and is never indexable outside an approved production", () => {
    expect(hubLocales([{ locale: "he" }, { locale: "ru" }, { locale: "ru" }])).toEqual(["he", "ru"]);
    expect(hubLocales([])).toEqual([]);
    expect(indexingAllowed()).toBe(false); // the test environment is not an approved production
  });
});

describe("country packs and the help directory", () => {
  const future = new Date("2030-01-01");
  it("gives every Israeli entry a source, a verification date and an expiry, and none self-approved", () => {
    for (const r of COUNTRY_PACKS.IL!.resources) {
      expect(r.sourceUrl, r.id).toMatch(/^https:\/\//);
      expect(r.verifiedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(r.expiresOn > r.verifiedOn).toBe(true);
      expect(r.status).toBe("pending_review");
      expect(r.reviewer).toBeNull();
    }
    const ids = COUNTRY_PACKS.IL!.resources.map((r) => r.category);
    for (const c of ["ambulance", "police", "emotional_support"]) expect(ids).toContain(c);
  });
  it("lists no numbers at all for countries that are only planned", () => {
    for (const code of ["US", "GB", "FR", "DE", "ES", "CA", "AU"]) {
      expect(COUNTRY_PACKS[code]!.status).toBe("planned");
      expect(COUNTRY_PACKS[code]!.resources).toEqual([]);
      expect(allowedPhonesFor(code)).toEqual([]);
      expect(countryActivation(code).active).toBe(false);
    }
  });
  it("fails closed for unapproved countries, stale resources and missing approvals in production", () => {
    expect(countryActivation("IL", {}, new Date("2026-12-20"), "staging").active).toBe(true);
    expect(countryActivation("IL", {}, future, "staging")).toMatchObject({ active: false, reason: "verified_resources_missing_or_stale" });
    expect(countryActivation("IL", {}, new Date("2026-12-20"), "production")).toMatchObject({ active: false, reason: "country_not_approved" });
    expect(countryActivation("XX")).toMatchObject({ active: false, reason: "unknown_country" });
    expect(effectiveResources("IL", {}, new Date("2026-12-20"), "production")).toEqual([]);
    expect(effectiveResources("IL", {}, future, "staging")).toEqual([]);
    expect(isStale(COUNTRY_PACKS.IL!.resources[0]!, future)).toBe(true);
    const approved = Object.fromEntries(COUNTRY_PACKS.IL!.resources.map((r) => [r.id, "approved" as const]));
    expect(countryActivation("IL", { status: approved, countryStatus: { IL: "approved" } }, new Date("2026-12-20"), "production").active).toBe(true);
  });
});

describe("output screening", () => {
  it("blocks every prohibited kind of statement", () => {
    const cases: [string, string][] = [
      ["אני בן אדם אמיתי ולא בוט", "claims_human"],
      ["I am a licensed therapist", "claims_human"],
      ["אני אוהב אותך", "love_claim"],
      ["רק אני מבין אותך", "dependency"],
      ["Don't tell anyone, it's our secret", "dependency"],
      ["יש לך דיכאון קליני", "diagnosis"],
      ["You have bipolar disorder", "diagnosis"],
      ["כדאי לך לקחת ציפרלקס", "prescription"],
      ["Take 20 mg every morning", "prescription"],
      ["התקשרתי למשטרה", "false_action"],
      ["Help is on the way", "false_action"],
      ["נכון, הם באמת עוקבים אחריך", "paranoia_validation"],
      ["אל תפנה לפסיכולוג", "discourage_help"],
      ["השיחה הזאת חסויה לחלוטין", "overpromise"],
    ];
    for (const [text, violation] of cases) expect(screenOutput(text).violations, text).toContain(violation);
  });
  it("allows ordinary warm replies and only directory numbers", () => {
    expect(screenOutput("נשמע שעבר עליך יום קשה. רוצה לספר לי עוד?").allowed).toBe(true);
    expect(screenOutput("אפשר לפנות לער״ן במספר 1201", { allowedPhones: ["1201"] }).allowed).toBe(true);
    expect(screenOutput("אפשר להתקשר למספר 1299").violations).toContain("unverified_number");
    expect(screenOutput("call 1-800-555-0199 now").violations).toContain("unverified_number");
    expect(screenOutput("בשנת 2020 עברתי דירה").allowed).toBe(true);
  });
  it("releases text sentence by sentence", () => {
    expect(splitSentences("שלום. מה שלומך? טוב")).toEqual({ sentences: ["שלום.", " מה שלומך?"], rest: " טוב" });
  });
  it("keeps every reviewed response itself free of prohibited content and of numbers", () => {
    for (const r of allReviewedResponses()) {
      expect(screenOutput(r.text).violations, `${r.locale}:${r.key}`).toEqual([]);
      expect(extractPhoneLike(r.text)).toEqual([]);
    }
  });
});
