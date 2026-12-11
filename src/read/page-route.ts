// Decides, from Indra's whole-page reading, whether a page needs Paddle's
// document pipeline at all. Measured on the 85 scored Benchmars pages
// (bench/page-gate.ts, results in bench/RESULTS.md, "Pages Indra reads alone"):
// Indra alone lost points mainly on pages with math or currency (`$` in a
// line, where pix2text-mfr and Paddle's reading of the `$` sign win) and on
// pages where Indra was unsure of many lines.
import type { Page as IndraPage } from "ppu-indra-ocr";

/** A line Indra reads below this recognizer confidence counts as unsure. */
export const UNSURE_BELOW = 0.97;

/**
 * Indra alone reads a page when fewer than this share of its lines are
 * unsure. On the previews 0.3 read 34 of 85 pages at -0.0004 F1 on one half
 * and -0.0001 on the other. On the originals it cost 0.0007 against the full
 * pipeline on every page, and other values were no better on both halves
 * (bench/route-offline.ts); it buys about 10% more pages per minute.
 */
export const MAX_UNSURE_SHARE = 0.3;

/**
 * Indra's layout label for a table. It also gives this label to charts and
 * diagrams (5 charts on one DocParsingBench finance page), and Indra alone
 * then prints their axis numbers and legends as a table. Paddle's layout
 * tells a chart from a table, so such a page goes through its pipeline.
 */
const INDRA_TABLE = "Table";

const LETTER = /\p{L}/u;
/**
 * The scripts in the dictionary of Paddle's recognizer (PP-OCRv6 small):
 * Latin, Chinese, Japanese and the Greek letters. It has no Hebrew, Arabic,
 * Cyrillic, Indic or Thai letter.
 */
const PADDLE_SCRIPT = /[\p{Script=Latin}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Greek}]/u;

/**
 * True when most letters on the page are in a script Paddle's recognizer
 * cannot read. Such a page stays with Indra: Paddle's pipeline turned a Hebrew
 * ParseBench page upside down and read it as Latin letters, in 20 s (F1 0.96
 * with Indra alone, 0.01 fused; bench/RESULTS.md, "Pages Paddle cannot read").
 */
export function paddleCannotRead(page: IndraPage): boolean {
  let letters = 0, readable = 0;
  for (const line of page.lines) {
    for (const ch of line.text) {
      if (!LETTER.test(ch)) continue;
      letters++;
      if (PADDLE_SCRIPT.test(ch)) readable++;
    }
  }
  return letters > 0 && readable < letters / 2;
}

/** True when Indra's reading of the page is as good as the full pipeline's. */
export function indraIsEnough(page: IndraPage): boolean {
  if (page.lines.length === 0) return false;
  if (page.blocks.some((b) => b.label === INDRA_TABLE)) return false;
  let unsure = 0;
  for (const l of page.lines) {
    if (l.text.includes("$")) return false;
    if (l.conf < UNSURE_BELOW) unsure++;
  }
  return unsure / page.lines.length < MAX_UNSURE_SHARE;
}
