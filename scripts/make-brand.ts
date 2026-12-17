import { chromium } from "@playwright/test";
import { readFileSync, writeFileSync } from "node:fs";
import { brand, brandName } from "../src/config/brand";

/**
 * Design D brand assets, generated from the one symbol file (public/brand/hug-d.svg):
 * favicon and app icons (symbol on a warm white tile; maskable with a 20% inset), horizontal and stacked lockups
 * (SVG and transparent PNG), social previews per language, and a neutral icon for discreet installation.
 * Run when the symbol or the wording changes: tsx scripts/make-brand.ts
 */
const OUT = "public/brand";
const TILE = "#FFFAF7";
const symbolSvg = readFileSync(`${OUT}/hug-d.svg`, "utf8");
const inner = symbolSvg.replace(/^[\s\S]*?<svg[^>]*>/, "").replace(/<\/svg>\s*$/, "").replace(/<title[^>]*>[\s\S]*?<\/title>/, "");
const W = 300;
const H = 282;
const fontCss = `@font-face{font-family:Heebo;font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync("public/fonts/heebo-hebrew-wght-normal.woff2").toString("base64")}) format("woff2");unicode-range:U+0590-05FF,U+FB1D-FB4F}
@font-face{font-family:Heebo;font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync("public/fonts/heebo-latin-wght-normal.woff2").toString("base64")}) format("woff2");unicode-range:U+0000-00FF,U+2000-206F}`;

/** The symbol placed in a square of `size`, occupying `share` of its width, centred. */
function placed(size: number, share: number): string {
  const s = (size * share) / Math.max(W, H);
  const x = (size - W * s) / 2;
  const y = (size - H * s) / 2;
  return `<g transform="translate(${x.toFixed(2)} ${y.toFixed(2)}) scale(${s.toFixed(4)})">${inner}</g>`;
}
const iconSvg = (rounded: boolean, share: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" ${rounded ? 'rx="112"' : ""} fill="${TILE}"/>${placed(512, share)}</svg>\n`;
const discreetSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="112" fill="#F2F0EC"/><rect x="146" y="112" width="220" height="288" rx="22" fill="#FFFFFF" stroke="#8A8F94" stroke-width="16"/><path d="M190 190h132M190 246h132M190 302h88" stroke="#8A8F94" stroke-width="16" stroke-linecap="round"/></svg>\n`;

function lockupSvg(kind: "horizontal" | "stacked"): string {
  const sym = `<svg x="0" y="0" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true">${inner}</svg>`;
  if (kind === "horizontal") {
    // Right-to-left reading: the symbol on the right, the Hebrew name and the domain to its left.
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 980 300" role="img" aria-label="${brand.nameHe} – ${brand.displayDomain}">
<style>text{font-family:Heebo,Arial,sans-serif}</style>
<g transform="translate(680 9)">${sym}</g>
<text x="640" y="150" text-anchor="start" direction="rtl" font-size="112" font-weight="800" fill="#321E28">${brand.nameHe}</text>
<text x="640" y="232" text-anchor="end" direction="ltr" font-size="52" font-weight="500" fill="#664451">${brand.displayDomain}</text>
</svg>\n`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 560" role="img" aria-label="${brand.nameHe} – ${brand.displayDomain}">
<style>text{font-family:Heebo,Arial,sans-serif}</style>
<g transform="translate(240 10) scale(0.8)">${sym}</g>
<text x="360" y="380" text-anchor="middle" direction="rtl" font-size="104" font-weight="800" fill="#321E28">${brand.nameHe}</text>
<text x="360" y="460" text-anchor="middle" direction="ltr" font-size="48" font-weight="500" fill="#664451">${brand.displayDomain}</text>
</svg>\n`;
}

const OG: Record<string, { tagline: string; note: string; dir: "rtl" | "ltr" }> = {
  he: { tagline: "מקום לדבר, בכל שעה", note: "תמיכה רגשית בחינם, בלי הרשמה. בינה מלאכותית שמקשיבה.", dir: "rtl" },
  en: { tagline: "A place to talk, at any hour", note: "Free emotional support, no sign-up. An AI that listens.", dir: "ltr" },
  ar: { tagline: "مكان للحديث، في أي ساعة", note: "دعم نفسي مجاني، بلا تسجيل. ذكاء اصطناعي يُصغي إليك.", dir: "rtl" },
  ru: { tagline: "Место, где можно поговорить", note: "Бесплатная эмоциональная поддержка, без регистрации. ИИ, который слушает.", dir: "ltr" },
};

async function main() {
  writeFileSync(`${OUT}/icon.svg`, iconSvg(true, 0.76));
  writeFileSync(`${OUT}/icon-maskable.svg`, iconSvg(false, 0.6)); // 20% inset on every side: inside the safe zone
  writeFileSync(`${OUT}/icon-discreet.svg`, discreetSvg);
  for (const k of ["horizontal", "stacked"] as const) writeFileSync(`${OUT}/lockup-${k}.svg`, lockupSvg(k));
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const png = async (svg: string, w: number, h: number, file: string, transparent = false) => {
    await page.setViewportSize({ width: w, height: h });
    await page.setContent(`<!doctype html><html><head><style>${fontCss}html,body{margin:0;background:transparent}svg{display:block;width:${w}px;height:${h}px}</style></head><body>${svg}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${OUT}/${file}`, omitBackground: transparent });
    console.log(`${OUT}/${file}`);
  };
  for (const n of [180, 192, 512]) await png(iconSvg(n !== 180, 0.76), n, n, `icon-${n}.png`);
  for (const n of [192, 512]) await png(iconSvg(false, 0.6), n, n, `icon-maskable-${n}.png`);
  for (const n of [192, 512]) await png(discreetSvg, n, n, `icon-discreet-${n}.png`);
  await png(lockupSvg("horizontal"), 980, 300, "lockup-horizontal.png", true);
  await png(lockupSvg("stacked"), 720, 560, "lockup-stacked.png", true);
  for (const [locale, t] of Object.entries(OG)) {
    // Share cards use the stacked lockup: symbol, name, domain, then one line of what the service is.
    const html = `<div dir="${t.dir}" lang="${locale}" style="width:1200px;height:630px;box-sizing:border-box;background:${TILE};display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;font-family:Heebo,system-ui,Arial,sans-serif;color:#321E28">
      <svg viewBox="0 0 ${W} ${H}" style="width:190px;height:179px" aria-hidden="true">${inner}</svg>
      <div style="font-size:80px;font-weight:800;line-height:1.05;margin-top:18px">${brandName(locale)}</div>
      <div dir="ltr" style="font-size:30px;font-weight:500;color:#664451;margin-top:6px">${brand.displayDomain}</div>
      <div style="font-size:42px;font-weight:700;color:#AD1749;margin-top:22px">${t.tagline}</div>
      <div style="font-size:28px;color:#664451;margin-top:10px;max-width:1000px">${t.note}</div></div>`;
    await page.setViewportSize({ width: 1200, height: 630 });
    await page.setContent(`<!doctype html><html><head><style>${fontCss}body{margin:0}</style></head><body>${html}</body></html>`);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${OUT}/og-${locale}.png` });
    console.log(`${OUT}/og-${locale}.png`);
  }
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
