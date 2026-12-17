// Rasterises the SVG brand marks into the PNG sizes that launchers need. Run: node scripts/make-icons.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";

const jobs = [
  ["public/brand/icon.svg", "public/brand/icon-180.png", 180],
  ["public/brand/icon.svg", "public/brand/icon-192.png", 192],
  ["public/brand/icon.svg", "public/brand/icon-512.png", 512],
  ["public/brand/icon-maskable.svg", "public/brand/icon-maskable-192.png", 192],
  ["public/brand/icon-maskable.svg", "public/brand/icon-maskable-512.png", 512],
];
const browser = await chromium.launch();
for (const [src, out, size] of jobs) {
  const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
  const svg = readFileSync(src, "utf8");
  await page.setContent(`<style>html,body{margin:0;background:transparent}svg{width:${size}px;height:${size}px;display:block}</style>${svg}`);
  writeFileSync(out, await page.screenshot({ omitBackground: true, clip: { x: 0, y: 0, width: size, height: size } }));
  await page.close();
}
await browser.close();
console.log("icons written");
