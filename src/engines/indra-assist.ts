// Puts Indra's whole-page reading to work inside Paddle's document pipeline,
// so Paddle spends its time only where Indra is not enough. Measured stage by
// stage on the Benchmars pages (bench/RESULTS.md, "Speed: stage by stage"):
//
// - Text lines: Indra's detector finds them (it beat Paddle's). A line keeps
//   Indra's reading when Indra was sure of it; Paddle's recognizer reads only
//   the rest, about 30% of the lines, with no loss of score.
// - Inline formulas: pix2text-mfr skips an inline formula whose line Indra
//   already read with closed `$...$` math, because the fusion replaces that
//   line with Indra's reading anyway. Display formulas and formulas inside
//   tables are always read.
//
// Both go through ppu-paddle-ocr's document hooks (`textLines`, `readFormula`).
import type { IndraOcrService } from "ppu-indra-ocr";
import type { Canvas } from "@napi-rs/canvas";
import type { DocumentResult, DocumentTextLine, FormulaContext, PaddleOcrService, TextLinesContext } from "ppu-paddle-ocr";
import { intervalIou, type Rect } from "../fusion/geometry.ts";
import type { PlacedLine } from "../fusion/match-lines.ts";
import { detectLines, type LineBox } from "./indra.ts";

/** A box in Paddle's form, in pixels of the page Paddle is reading. */
export type PaddleBox = { x: number; y: number; width: number; height: number };

/**
 * Paddle's recognizer expects its own detector's boxes, which are larger than
 * Indra's. Medians over 5,369 lines both detectors found on the Benchmars
 * pages, in units of Indra's line height: 0.27 above the text, 0.21 below,
 * 0.40 left and 0.41 right. (ppu-indra-ocr's README says 1.8 x the height;
 * trimming by that cut descenders off.)
 */
export const PADDLE_BOX_PADDING = { top: 0.27, bottom: 0.21, left: 0.4, right: 0.41 } as const;

/** Indra's tight box `[x0, y0, x1, y1]` padded the way Paddle's detector pads, kept inside the page. */
export function paddleBoxOf([x0, y0, x1, y1]: readonly number[], pageWidth: number, pageHeight: number): PaddleBox {
  const h = y1 - y0;
  const x = Math.max(0, x0 - PADDLE_BOX_PADDING.left * h);
  const y = Math.max(0, y0 - PADDLE_BOX_PADDING.top * h);
  return {
    x,
    y,
    width: Math.min(pageWidth, x1 + PADDLE_BOX_PADDING.right * h) - x,
    height: Math.min(pageHeight, y1 + PADDLE_BOX_PADDING.bottom * h) - y,
  };
}

/**
 * A line keeps Indra's reading at or above this recognizer confidence; Paddle
 * reads the rest. On the Benchmars originals (the full-size pages the
 * benchmark reads) 0.90 scored 0.9591 against 0.9575 for 0.97, higher on both
 * halves; 0.95 and 0.99 scored 0.9574 and 0.9573 (bench/RESULTS.md,
 * "originals"). 0.97 had been chosen on the 1,000 px previews.
 */
export const KEEP_INDRA_MIN_CONFIDENCE = 0.9;

/** A line Indra read with at least one closed `$...$`. */
export const INLINE_MATH = /\$[^$]+\$/;

/**
 * Paddle's detection box and Indra's own line box are the same line when they
 * overlap this much. Both come from Indra's detector on nearly the same image,
 * so a real pair overlaps almost fully; a line that a painted-over formula cut
 * short does not pass, and goes to Paddle's recognizer.
 */
const SAME_BOX_X = 0.9;
const SAME_BOX_Y = 0.8;

/** What the page reader already knows about a page when it hands it to Paddle. */
export type IndraReading = {
  /** Indra's lines, with text and confidence (indraPlacedLines). */
  lines: readonly PlacedLine[];
  /** Indra's detector boxes on the same image. */
  boxes: readonly LineBox[];
  /** The detector long side the page is read at; undefined for the model's own (dense-print.ts). */
  detLongSide: number | undefined;
  /**
   * True when the page reader turned the page upright and Indra's reading of
   * the turned page says upright. Paddle then skips its own page orientation
   * step: on a sideways table with an upright page header its classifier
   * took the page given sideways for upright, and the page given upright for
   * sideways (bench/RESULTS.md, "Pages Indra reads as turned").
   */
  upright: boolean;
};

/** Reads a page with Paddle's document pipeline, helped by what Indra read. */
export type AssistedPaddle = (page: Canvas, indra: IndraReading) => Promise<DocumentResult>;

const rectOf = (b: PaddleBox): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height });
const sameBox = (a: Rect, b: Rect) => intervalIou(a.x0, a.x1, b.x0, b.x1) >= SAME_BOX_X && intervalIou(a.y0, a.y1, b.y0, b.y1) >= SAME_BOX_Y;
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
const holdsCentre = (outer: Rect, inner: Rect) => {
  const cx = (inner.x0 + inner.x1) / 2, cy = (inner.y0 + inner.y1) / 2;
  return cx >= outer.x0 && cx <= outer.x1 && cy >= outer.y0 && cy <= outer.y1;
};

/** The one Indra line in the same place as `box`, or null when there is none or more than one. */
function indraLineAt(box: Rect, indra: readonly PlacedLine[]): PlacedLine | null {
  const found = indra.filter((l) => sameBox(box, l.rect));
  return found.length === 1 ? found[0]! : null;
}

/** True when pix2text-mfr's reading of this region would be replaced by Indra's line anyway. */
function indraHasFormula(formula: FormulaContext, indra: readonly PlacedLine[]): boolean {
  if (!formula.sameFrame || formula.region.label !== "inline_formula") return false;
  const rect = rectOf(formula.region.box);
  if (formula.regions.some((r) => r.label === "table" && holdsCentre(rectOf(r.box), rect))) return false;
  const lines = indra.filter((l) => holdsCentre(l.rect, rect));
  return lines.length === 1 && INLINE_MATH.test(lines[0]!.text);
}

/**
 * The page's text lines for Paddle: Indra's detector boxes, padded as Paddle's
 * detector pads them, each with Indra's reading when Indra was sure of it and
 * the line is still where Indra saw it.
 */
async function textLinesOf(page: TextLinesContext, indra: IndraOcrService, given: IndraReading): Promise<DocumentTextLine[]> {
  // Paddle paints over the formulas it read before it reads text, and a fresh
  // pass finds no lines there; the page reader's boxes still have them. So they
  // are reused only when nothing was painted.
  const reuse = page.sameFrame && page.formulasRead.length === 0;
  const boxes: readonly LineBox[] = reuse ? given.boxes : await detectLines(indra, page.canvas as never, given.detLongSide);
  const painted = page.formulasRead.map(rectOf);
  return boxes.map(([x0, y0, x1, y1]) => {
    const box = paddleBoxOf([x0, y0, x1, y1], page.canvas.width, page.canvas.height);
    const line = page.sameFrame ? indraLineAt({ x0, y0, x1, y1 }, given.lines) : null;
    const keep = line && line.conf >= KEEP_INDRA_MIN_CONFIDENCE && !line.text.includes("$") && !painted.some((f) => overlaps(f, line.rect));
    return keep ? { box, text: line.text, confidence: line.conf } : { box };
  });
}

/** The reader that runs Paddle's document pipeline with Indra's lines and formula readings. */
export function installIndraAssist(paddle: PaddleOcrService, indra: IndraOcrService): AssistedPaddle {
  return (canvas, given) =>
    paddle.recognizeDocument(canvas as never, {
      // The page reader flattens a photo before it calls this.
      unwarp: false,
      ...(given.upright ? { orientation: false } : {}),
      textLines: (page) => textLinesOf(page, indra, given),
      readFormula: (formula) => !indraHasFormula(formula, given.lines),
    });
}
