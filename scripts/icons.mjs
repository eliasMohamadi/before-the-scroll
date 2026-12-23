// Redraws the PNG icons from public/icon.svg: node scripts/icons.mjs
import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const browser = await chromium.launch({ channel: "msedge" });
for (const size of [180, 512]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(`<style>body{margin:0}svg{display:block}</style>${readFileSync("public/icon.svg", "utf8")}`);
  await page.screenshot({ path: `public/icon-${size}.png` });
}
await browser.close();
