// Repairs two recognizer errors in plain text that are wrong wherever they
// occur, so they apply on every page, not only on pages with formulas:
//
// - A zero read as the letter o inside a number: "£100,o0o", "6o days",
//   "o.5 per cent". Indra does this with the digits of The Economist's font.
// - A LaTeX command outside math: "a zero-order \lambda/2-plate", "n\leq".
//   Indra writes some symbols as LaTeX without `$`, and the scorer then counts
//   "lambda" or "leq" as words.
//
// On the Benchmars originals both together raised word F1 from 0.9606 to
// 0.9608 on 15 pages, and lowered none (bench/RESULTS.md, 2026-12-08).
import type { Segment } from "./types.ts";

/**
 * A run of digits, separators and o/O that holds at least one digit and one
 * o, and touches no letter or digit on either side. The lookbehind keeps a
 * match from starting inside a longer run ("abc10o").
 */
const NUMBER_WITH_O = /(?<![\p{L}\d.,])(?=[\d.,oO]*\d)(?=[\d.,]*[oO])[\d.,oO]*[\doO](?![\p{L}\d])/gu;
const LETTER_O = /[oO]/g;
/**
 * ponytail: any backslash and letters counts as LaTeX, so a Windows path in
 * prose ("C:\Users") would lose its words to math; a list of LaTeX commands
 * would avoid that if such text appears.
 */
const LATEX_COMMAND = /\\[a-zA-Z]+/g;

/** Text with each zero that was read as the letter o inside a number written as 0. */
export function fixNumberZeros(text: string): string {
  return text.replace(NUMBER_WITH_O, (run) => run.replace(LETTER_O, "0"));
}

/** A text segment repaired; each LaTeX command in it becomes its own math segment. */
export function repairSegment(segment: Segment): Segment[] {
  if (segment.kind !== "text") return [segment];
  const text = fixNumberZeros(segment.text);
  const out: Segment[] = [];
  let at = 0;
  for (const m of text.matchAll(LATEX_COMMAND)) {
    const before = text.slice(at, m.index).trim();
    if (before) out.push({ kind: "text", text: before, box: segment.box });
    out.push({ kind: "math", text: m[0], box: segment.box });
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) out.push({ kind: "text", text: rest, box: segment.box });
  return out;
}

/** The same repairs on Markdown text outside math (Indra's own Markdown): commands become `$...$`. */
export function repairMarkdownText(text: string): string {
  return fixNumberZeros(text).replace(LATEX_COMMAND, (command) => `$${command}$`);
}
