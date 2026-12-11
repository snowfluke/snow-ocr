// Text the line detector missed inside a text block.
//
// Paddle's layout finds a paragraph by its look; Indra's detector finds the
// paragraph's lines, on the whole page at a long side of 1,024 px. Tight
// lines that run at a slight tilt can go missing there: on the ParseBench
// scan `skewmac` the detector found one of a typewritten paragraph's seven
// lines, and the page lost the paragraph (word F1 0.344). The block's crop is
// larger in the detector's input than the whole page was, and there the same
// detector finds all seven lines (0.776). So a text block whose lines cover
// little of its height is read again as a crop, and the second reading is
// taken when it is sure and holds much more text
// (bench/RESULTS.md, "Text blocks with few lines").
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { IndraOcrService } from "ppu-indra-ocr";
import { KEEP_INDRA_MIN_CONFIDENCE } from "../engines/indra-assist.ts";
import { boundingRect, type Rect } from "../fusion/geometry.ts";
import { splitInlineMath } from "../page/segments.ts";
import type { Block, Line, TextBlock } from "../page/types.ts";

export const SPARSE_BLOCK = {
  /** A block this many of the page's median line heights tall has room for lines that went missing. */
  minLineHeights: 3,
  /**
   * The lines found in the block cover at most this share of its height.
   * `skewmac`'s paragraph measured 0.34. From 0.45 to 0.6 the same two blocks
   * of 1,344 pages took a second reading; at 0.3 `skewmac` no longer did, and
   * at 0.75 a slide's formula was read as text (-0.196).
   */
  maxLineCover: 0.45,
  /** Page pixels kept around the block in the crop, so the first and last line are not cut. */
  cropMargin: 10,
  /** The second reading needs this many sure lines: a signature gave one printed word and scribbles. */
  minSureLines: 2,
  /** The sure lines hold at least this many letters and digits. */
  minSureLetters: 20,
  /** The sure lines hold this many times the letters and digits the block had. At 1.3 a block of loose handwriting was taken too. */
  minGrowth: 2,
  /** A line of a reading that is taken stays out below this confidence: the fragments around the lines (`f` at 0.38). */
  keepConfidence: 0.5,
} as const;

/** A line Indra read in a block's crop, placed on the page. */
export type CropLine = { rect: Rect; text: string; conf: number };

const NOT_LETTER = /[^\p{L}\p{N}]/gu;
const letters = (text: string) => text.replace(NOT_LETTER, "").length;
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[xs.length >> 1] ?? 0;
const holdsCentre = (outer: Rect, inner: Rect) => {
  const cx = (inner.x0 + inner.x1) / 2, cy = (inner.y0 + inner.y1) / 2;
  return cx >= outer.x0 && cx <= outer.x1 && cy >= outer.y0 && cy <= outer.y1;
};
const lineRects = (lines: readonly Line[]) => lines.filter((l) => l.segments.length > 0).map((l) => boundingRect(l.segments.map((s) => s.box)));
/** Where a block prints: its lines, or the whole box of a table, formula or code block. */
const printedRects = (b: Block): Rect[] => ("lines" in b ? lineRects(b.lines) : [b.box]);

/** Share of `box`'s height that `rects` cover, each clipped to the box. */
function heightCovered(box: Rect, rects: readonly Rect[]): number {
  const spans = rects.map((r) => [Math.max(r.y0, box.y0), Math.min(r.y1, box.y1)] as const).filter(([a, b]) => b > a).sort((p, q) => p[0] - q[0]);
  let covered = 0, end = -Infinity;
  for (const [a, b] of spans) {
    if (b <= end) continue;
    covered += b - Math.max(a, end);
    end = b;
  }
  return covered / (box.y1 - box.y0);
}

/**
 * Text blocks with room for lines the detector did not find. Lines that
 * another block prints inside the box count as found, and so does a table:
 * layout boxes overlap, and that text is on the page already.
 */
export function sparseTextBlocks(blocks: readonly Block[]): TextBlock[] {
  const lineHeight = median(blocks.flatMap((b) => ("lines" in b ? lineRects(b.lines) : [])).map((r) => r.y1 - r.y0));
  if (lineHeight === 0) return [];
  const printed = blocks.flatMap(printedRects);
  return blocks.filter((b): b is TextBlock => {
    if (b.kind !== "text" || b.role === "furniture" || b.role === "unread-formula") return false;
    if (b.box.y1 - b.box.y0 < SPARSE_BLOCK.minLineHeights * lineHeight) return false;
    return heightCovered(b.box, printed.filter((r) => holdsCentre(b.box, r))) <= SPARSE_BLOCK.maxLineCover;
  });
}

/**
 * The block's lines from a second reading of its crop, or null when that
 * reading is not sure enough or holds too little more than the block had.
 * `printedElsewhere` are the places other blocks print: a crop line there is
 * on the page already.
 */
export function rereadLines(block: TextBlock, printedElsewhere: readonly Rect[], crop: readonly CropLine[]): Line[] | null {
  const fresh = crop.filter((l) => l.text.trim() !== "" && !printedElsewhere.some((r) => holdsCentre(r, l.rect)));
  const sure = fresh.filter((l) => l.conf >= KEEP_INDRA_MIN_CONFIDENCE);
  const had = letters(block.lines.flatMap((l) => l.segments.map((s) => s.text)).join(""));
  const found = letters(sure.map((l) => l.text).join(""));
  if (sure.length < SPARSE_BLOCK.minSureLines || found < Math.max(SPARSE_BLOCK.minSureLetters, SPARSE_BLOCK.minGrowth * had)) return null;
  return fresh.filter((l) => l.conf >= SPARSE_BLOCK.keepConfidence).map((l) => ({ segments: splitInlineMath(l.text, l.rect) }));
}

/** `blocks` with each sparse text block read again by Indra as a crop of `page`, where that reading is taken. */
export async function rereadSparseBlocks(indra: Pick<IndraOcrService, "convert">, page: Canvas, blocks: Block[]): Promise<Block[]> {
  const sparse = sparseTextBlocks(blocks);
  if (sparse.length === 0) return blocks;
  const out = [...blocks];
  for (const block of sparse) {
    const x0 = Math.max(0, Math.floor(block.box.x0) - SPARSE_BLOCK.cropMargin), y0 = Math.max(0, Math.floor(block.box.y0) - SPARSE_BLOCK.cropMargin);
    const x1 = Math.min(page.width, Math.ceil(block.box.x1) + SPARSE_BLOCK.cropMargin), y1 = Math.min(page.height, Math.ceil(block.box.y1) + SPARSE_BLOCK.cropMargin);
    const crop = createCanvas(x1 - x0, y1 - y0);
    crop.getContext("2d").drawImage(page, -x0, -y0);
    const read = await indra.convert(crop as never);
    // A crop Indra turns or reads in columns has its boxes on another frame.
    if (read.rotation !== 0 || read.vertical) continue;
    const placed = read.lines.map((l): CropLine => ({ rect: { x0: l.box[0] + x0, y0: l.box[1] + y0, x1: l.box[2] + x0, y1: l.box[3] + y0 }, text: l.text, conf: l.conf }));
    // `out`, not `blocks`: two sparse blocks can lie over the same lines, and the second must see what the first took.
    const lines = rereadLines(block, out.filter((b) => b !== block).flatMap(printedRects), placed);
    if (lines) out[out.indexOf(block)] = { ...block, lines };
  }
  return out;
}
