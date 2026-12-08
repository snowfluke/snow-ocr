// Makes assets/sample-page.pdf from assets/sample-page.html: one A4 page, the
// size the page is set for (1240 x 1754 px is A4 at 150 dpi), scaled to fit
// with no margins, so nothing spills onto a second page. (Printed at 1240 x
// 1754 CSS px, the page rendered at 2583 x 3653 for reading, and the table
// reader took one cell's "(degrees C)" for a formula.) Chrome prints the text as a text layer, so the PDF tests
// snow-ocr's text-layer path. Needs Google Chrome; uses playwright-core.
// Usage: bun scripts/sample-page/make-sample-pdf.ts
import path from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright-core";
import { countPdfPages } from "ppu-paddle-ocr/pdf";

const root = path.join(import.meta.dir, "../..");
const out = path.join(root, "assets/sample-page.pdf");
const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(path.join(root, "assets/sample-page.html")).href);
  // A4 is 794 CSS px wide.
  await page.pdf({ path: out, format: "A4", scale: 794 / 1240, margin: { top: "0", right: "0", bottom: "0", left: "0" }, printBackground: true });
} finally {
  await browser.close();
}
const pages = await countPdfPages(await Bun.file(out).arrayBuffer());
if (pages !== 1) throw new Error(`assets/sample-page.pdf has ${pages} pages, expected 1`);
console.log("assets/sample-page.pdf: 1 page");
