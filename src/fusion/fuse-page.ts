// Fuses one page: Paddle's blocks are the skeleton, and Indra's lines check
// each line. The steps and their order are the ones measured with
// bench/score-fusion.ts (results in bench/RESULTS.md). A third reader
// (ppu-ocria-nano) was measured and removed: it changed the score by less
// than the noise between the two halves of the pages.
import { splitInlineMath } from "../page/segments.ts";
import { repairSegment } from "../page/text-repairs.ts";
import type { Block, Segment } from "../page/types.ts";
import { boundingRect } from "./geometry.ts";
import { partnerLine, type PlacedLine } from "./match-lines.ts";
import { DENSE_MATH_MIN_FORMULAS, joinComparisons, MATH_PAGE_MIN_FORMULAS, splitDenseMath, splitMathVariables } from "./math-variables.ts";
import { fixWordBreaks } from "./word-breaks.ts";

export type FusionInput = {
  /** Paddle's blocks, in reading order. */
  blocks: readonly Block[];
  /** True when Paddle turned the page; Indra's boxes are then on another frame. */
  rotated: boolean;
  /** Indra's lines, with inline math as `$...$`. */
  indra: readonly PlacedLine[];
  /** Paddle's recognizer confidence of its text segments; a segment Indra's reading kept carries Indra's. */
  paddleConfidence: ReadonlyMap<Segment, number>;
};

/**
 * A line of one text segment that Paddle's recognizer read below this
 * confidence takes Indra's reading instead. On degraded scans Paddle reads
 * worse than Indra ("coetboisãa" for "contribuirán"); lines Indra kept come
 * back at Indra's own confidence, which is 0.90 or more, so they never fall
 * below it (bench/RESULTS.md, "Paddle confidence floor").
 */
export const PADDLE_MIN_CONFIDENCE = 0.9;

/** A line that Indra read with at least one closed `$...$`. */
const INLINE_MATH = /\$[^$]+\$/;

/**
 * Formulas on the page, from both engines: Paddle's formula blocks and math
 * segments, and Indra's lines with inline math. Indra's count matters when
 * Paddle did not read the inline formulas itself (bench/RESULTS.md, "Indra's
 * math in place of Paddle's").
 */
function formulaCount(blocks: readonly Block[], indra: readonly PlacedLine[]): number {
  let n = 0;
  for (const b of blocks) {
    if (b.kind === "formula") n++;
    if (b.kind === "text" && b.role === "unread-formula") n++;
    if ("lines" in b) for (const l of b.lines) for (const s of l.segments) if (s.kind === "math") n++;
  }
  for (const l of indra) if (INLINE_MATH.test(l.text)) n++;
  return n;
}

export function fusePage({ blocks, rotated, indra, paddleConfidence }: FusionInput): Block[] {
  const formulas = formulaCount(blocks, indra);
  const mathPage = formulas >= MATH_PAGE_MIN_FORMULAS, denseMath = formulas >= DENSE_MATH_MIN_FORMULAS;
  const canCompare = !rotated && indra.length > 0;
  return blocks.map((block) => {
    if (!("lines" in block)) return block;
    let lines = block.lines;

    // 1. A line of one text segment that Paddle was unsure of takes Indra's
    // reading, unless Indra's has a `$`. Other lines: Indra's word breaks
    // replace Paddle's when the characters match.
    if (canCompare) {
      lines = lines.map((line) => ({
        segments: line.segments.map((s) => {
          if (s.kind !== "text") return s;
          const partner = partnerLine(s.box, indra);
          if (!partner) return s;
          // A segment with no confidence did not come from Paddle's recognizer: no floor.
          const conf = paddleConfidence.get(s);
          const unsure = line.segments.length === 1 && conf !== undefined && conf < PADDLE_MIN_CONFIDENCE && !partner.text.includes("$");
          return { ...s, text: unsure ? partner.text : fixWordBreaks(s.text, partner.text) };
        }),
      }));
    }

    // 2. Inline math: on a page with formulas, a line that Indra reads with
    // inline math takes Indra's reading, because Paddle reads inline formulas
    // as plain letters and digits. A reading that keeps a `$` in its text is
    // refused: one unpaired sign turns the prose that follows into math.
    if (mathPage && canCompare) {
      lines = lines.map((line) => {
        if (line.segments.length === 0) return line;
        const box = boundingRect(line.segments.map((s) => s.box));
        const partner = partnerLine(box, indra);
        if (!partner || !partner.text.includes("$")) return line;
        const segments = splitInlineMath(partner.text, box);
        return segments.some((s) => s.kind === "text" && s.text.includes("$")) ? line : { segments };
      });
    }

    // 3. Variables: on a page with formulas, lone letters are math.
    if (mathPage) lines = lines.map((line) => ({ segments: line.segments.flatMap(splitMathVariables) }));
    // On a page dense with formulas, more of the stray tokens are math.
    if (denseMath) lines = lines.map((line) => ({ segments: joinComparisons(line.segments.flatMap(splitDenseMath)) }));

    // 4. Repairs on every page: zeros read as o, LaTeX commands outside math.
    lines = lines.map((line) => ({ segments: line.segments.flatMap(repairSegment) }));

    return { ...block, lines };
  });
}
