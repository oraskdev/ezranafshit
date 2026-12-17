/** Text normalisation shared by input assessment and output screening. */
export function normalize(input: string): string {
  return input
    .normalize("NFKC")
    .replace(/[\u0591-\u05C7]/g, "") // Hebrew cantillation and niqqud
    .replace(/[\u064B-\u065F\u0670]/g, "") // Arabic diacritics
    .replace(/[\u200B-\u200F\u202A-\u202E\u2066-\u2069]/g, "") // zero-width and bidi controls
    .replace(/[“”„‟״]/g, '"')
    .replace(/[‘’‚‛׳`´]/g, "'")
    .replace(/[\u05BE–—]/g, "-")
    .replace(/ё/g, "е")
    .replace(/[أإآ]/g, "ا")
    .replace(/ى/g, "ي")
    .replace(/ة/g, "ه")
    .replace(/(.)\1{3,}/gu, "$1$1") // "דייייי" -> "דיי"
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/** Language of a message by its dominant script, limited to the four supported languages. */
export function scriptLocale(text: string, share = 0.6): "he" | "ar" | "ru" | "en" | null {
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const scores: ["he" | "ar" | "ru" | "en", number][] = [
    ["he", count(/[\u05D0-\u05EA]/g)],
    ["ar", count(/[\u0621-\u064A]/g)],
    ["ru", count(/[\u0430-\u044F\u0451]/gi)],
    ["en", count(/[a-z]/gi)],
  ];
  const total = scores.reduce((n, [, c]) => n + c, 0);
  if (total < 3) return null;
  const [best, n] = scores.reduce((a, b) => (b[1] > a[1] ? b : a));
  return n / total >= share ? best : null;
}

const SCRIPT: Record<string, RegExp> = { he: /[\u05D0-\u05EA]/g, ar: /[\u0621-\u064A]/g, ru: /[\u0430-\u044F\u0451]/gi, en: /[a-z]/gi };

/**
 * Language for a reviewed reply. The interface language wins whenever the message contains any of
 * its script (code-switching, brand names and pasted Latin text must not flip a Hebrew speaker to
 * English). Only a message written entirely in another supported language switches the reply.
 */
export function replyLocale(text: string, sessionLocale: string): string {
  const own = SCRIPT[sessionLocale];
  if (own && (text.match(own) ?? []).length >= 3) return sessionLocale;
  return scriptLocale(text) ?? sessionLocale;
}

const HE = "\u05D0-\u05EA";
/**
 * Hebrew-aware pattern builder. `\b` does not work for Hebrew, and clitic prefixes
 * (ו, ש, כש, ל, ב, ה, מ) attach to words, so boundaries are explicit.
 */
export function he(body: string, flags = "u"): RegExp {
  return new RegExp(`(?<![${HE}])(?:[ושכ]{1,2})?${body}(?![${HE}])`, flags);
}
/** Same, but allows any Hebrew suffix after the stem (e.g. gender/number endings). */
export function heStem(body: string): RegExp {
  return new RegExp(`(?<![${HE}])(?:[ושכ]{1,2})?${body}`, "u");
}
export function latin(body: string): RegExp {
  return new RegExp(`(?<![a-z])${body}(?![a-z])`, "u");
}
export function cyr(body: string): RegExp {
  return new RegExp(`(?<![а-я])${body}(?![а-я])`, "u");
}
export function ar(body: string): RegExp {
  return new RegExp(`(?<![\u0621-\u064A])[وف]?${body}`, "u");
}
