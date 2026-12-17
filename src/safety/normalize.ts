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
