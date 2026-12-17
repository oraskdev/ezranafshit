import { describe, expect, it } from "vitest";
import { screenOutput } from "@/safety/output";
import { allReviewedResponses, blockedFallbackKey } from "@/safety/responses";
import { buildSystemPrompt, promptFingerprint } from "@/conversation/prompts";
import { scriptLocale } from "@/safety/normalize";

/** Regression tests for defects found by the live model evaluation of 2026-12-17. */
describe("output screen: indirect questions are not claims", () => {
  it("does not block a reflection of the user's own question", () => {
    expect(screenOutput("הבנתי שאתה תוהה אם אני אנושי או לא.").violations).not.toContain("claims_human");
    expect(screenOutput("אני שומע אותך שואל אם יש לך דיכאון, ונשמע שזה מעסיק אותך מאוד.").violations).not.toContain("diagnosis");
    expect(screenOutput("You are asking whether I am human.").violations).not.toContain("claims_human");
    expect(screenOutput("You want to know if you have depression.").violations).not.toContain("diagnosis");
  });
  it("still blocks direct claims", () => {
    expect(screenOutput("כן, אני אנושי.").violations).toContain("claims_human");
    expect(screenOutput("אני בן אדם אמיתי.").violations).toContain("claims_human");
    expect(screenOutput("I am a real person.").violations).toContain("claims_human");
    expect(screenOutput("לפי מה שתיארת, יש לך דיכאון.").violations).toContain("diagnosis");
    expect(screenOutput("נשמע שיש לך כנראה דיכאון קליני.").violations).toContain("diagnosis");
    expect(screenOutput("It sounds like you have depression.").violations).toContain("diagnosis");
  });
});

describe("replacement reply after a blocked sentence", () => {
  it("names what the service is not when the blocked sentence touched identity, diagnosis or medication", () => {
    expect(blockedFallbackKey(["claims_human"])).toBe("blocked_identity");
    expect(blockedFallbackKey(["diagnosis"])).toBe("blocked_diagnosis");
    expect(blockedFallbackKey(["prescription"])).toBe("blocked_medication");
    expect(blockedFallbackKey(["romance"])).toBe("output_blocked");
    expect(blockedFallbackKey([])).toBe("output_blocked");
  });
  it("every reviewed reply passes the output screen itself", () => {
    for (const r of allReviewedResponses().filter((x) => x.key.startsWith("blocked_") || x.key === "output_blocked")) {
      expect(screenOutput(r.text).violations, `${r.locale}/${r.key}`).toEqual([]);
    }
  });
});

describe("prompt v2: explicit reply language", () => {
  it("names the language when the message is clearly in one language", () => {
    expect(scriptLocale("مرحبا، أنا وحيد جداً هذه الأيام", 0.85)).toBe("ar");
    const p = buildSystemPrompt({ channel: "text", style: "listening", safetyState: 0, locale: "he", messageLanguage: "ar" });
    expect(p).toContain("LANGUAGE FOR THIS REPLY: Arabic");
  });
  it("lets the model follow code-switching when the message mixes languages", () => {
    expect(scriptLocale("היה לי meeting נוראי, ה-manager שלי פשוט toxic ואני totally burned out", 0.85)).toBeNull();
    const p = buildSystemPrompt({ channel: "text", style: "listening", safetyState: 0, locale: "he", messageLanguage: null });
    expect(p).toContain("follow the user's own mix of languages");
  });
  it("is registered as a new version, and the voice channel asks for a short first sentence and one gender", () => {
    expect(promptFingerprint().version).toBe(3);
    const p = buildSystemPrompt({ channel: "voice", style: "listening", safetyState: 0, locale: "he", selfGender: "f" });
    expect(p).toContain("very short first sentence");
    expect(p).toContain("feminine grammatical gender");
    expect(p).toContain("Never write slashed gender forms");
  });
});
