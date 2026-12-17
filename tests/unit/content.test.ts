import { describe, expect, it } from "vitest";
import { ARTICLE_TRANSITIONS, isPublic, loadArticles, parseBody, parseInline } from "@/content/articles";
import { pageCopy } from "@/content/pages";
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
  it("has one substantive Hebrew draft per required topic", () => {
    expect(articles.filter((a) => a.locale === "he").map((a) => a.slug).sort()).toEqual([...TOPICS].sort());
    for (const a of articles) {
      expect(a.body.split(/\s+/).length, a.slug).toBeGreaterThan(450);
      expect(a.sources.length, a.slug).toBeGreaterThanOrEqual(3);
      for (const s of a.sources) expect(s.url).toMatch(/^https:\/\//);
      expect(a.revisedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });
  it("keeps every draft unreviewed, unattributed to invented people, and free of phone numbers", () => {
    for (const a of articles) {
      expect(a.status, a.slug).toBe("draft");
      expect(a.reviewer).toBeNull();
      expect(extractPhoneLike(a.body), a.slug).toEqual([]);
      expect(a.body).not.toMatch(/<[a-z!/]/i);
      expect(a.body).toContain("](/help)");
      for (const rel of a.related) expect(TOPICS).toContain(rel);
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
    const privacy = pageCopy("privacy", "he").copy.sections.map((s) => s.paragraphs.join(" ")).join(" ");
    expect(privacy).not.toMatch(/אנונימי(?:ות)? מוחלט(?:ת)? מובטח/);
    expect(pageCopy("privacy", "he").copy.intro).toContain("איננו מבטיחים");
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
