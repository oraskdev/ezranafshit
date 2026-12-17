import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
import { brandName } from "../src/config/brand";

/**
 * Social preview images (1200x630) per language: the name, the promise and the honest one-line description.
 * Rendered from plain HTML with the site's own icon; run when the wording changes: tsx scripts/make-og.ts
 */
const TEXT: Record<string, { tagline: string; note: string; dir: "rtl" | "ltr" }> = {
  he: { tagline: "מקום לדבר, בכל שעה", note: "תמיכה רגשית בחינם, בלי הרשמה. בינה מלאכותית שמקשיבה.", dir: "rtl" },
  en: { tagline: "A place to talk, at any hour", note: "Free emotional support, no sign-up. An AI that listens.", dir: "ltr" },
  ar: { tagline: "مكان للحديث، في أي ساعة", note: "دعم نفسي مجاني، بلا تسجيل. ذكاء اصطناعي يُصغي إليك.", dir: "rtl" },
  ru: { tagline: "Место, где можно поговорить", note: "Бесплатная эмоциональная поддержка, без регистрации. ИИ, который слушает.", dir: "ltr" },
};

async function main() {
  const icon = readFileSync("public/brand/icon.svg", "utf8");
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [locale, t] of Object.entries(TEXT)) {
    await page.setContent(`<!doctype html><html lang="${locale}" dir="${t.dir}"><body style="margin:0;width:1200px;height:630px;display:flex;align-items:center;gap:56px;padding:0 90px;box-sizing:border-box;background:#faf7f2;color:#1f2a2e;font-family:system-ui,'Segoe UI',Arial,sans-serif">
      <div style="width:220px;height:220px;flex:none">${icon.replace("<svg", '<svg width="220" height="220"')}</div>
      <div><div style="font-size:84px;font-weight:800;line-height:1.05">${brandName(locale)}</div>
      <div style="font-size:46px;margin-top:22px;color:#3f6f8f;font-weight:700">${t.tagline}</div>
      <div style="font-size:30px;margin-top:22px;color:#4a5a60">${t.note}</div></div></body></html>`);
    await page.screenshot({ path: `public/brand/og-${locale}.png` });
    console.log(`public/brand/og-${locale}.png`);
  }
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
