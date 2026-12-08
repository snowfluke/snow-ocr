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
// Debt: ppu-paddle-ocr 6.9.0 has no options for either, so this replaces
// private members of the service and of its document pipeline. The version is
// pinned in package.json, and installIndraAssist throws at start-up if a
// member it needs is gone. Upstream options for a text source and a formula
// filter would clear this.
import type { IndraOcrService } from "ppu-indra-ocr";
import type { DocumentResult, PaddleOcrService } from "ppu-paddle-ocr";
import { intervalIou, type Rect } from "../fusion/geometry.ts";
import type { PlacedLine } from "../fusion/match-lines.ts";
import type { LineBox } from "./indra.ts";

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
const INLINE_MATH = /\$[^$]+\$/;

/**
 * Paddle's detection box and Indra's own line box are the same line when they
 * overlap this much. Both come from Indra's detector on nearly the same image,
 * so a real pair overlaps almost fully; a line that a painted-over formula cut
 * short does not pass, and goes to Paddle's recognizer.
 */
const SAME_BOX_X = 0.9;
const SAME_BOX_Y = 0.8;

type PageCanvas = { width: number; height: number };
type Region = { label: string; box: PaddleBox };
type Reading = { text: string; box: PaddleBox; confidence: number };
type FormulaReading = { latex: string; confidence: number };

/** The private members of PaddleOcrService 6.9.0 and its document pipeline that this uses. */
type PaddleInternals = {
  detector: { run(page: unknown): Promise<PaddleBox[]> };
  readDocumentText(page: PageCanvas, known: readonly unknown[], hooks: unknown): Promise<Reading[]>;
  document?: {
    pipeline: {
      makeUpright(image: PageCanvas, source: unknown, options: unknown): Promise<{ canvas: PageCanvas }>;
      stages: {
        layout: { run(page: PageCanvas): Promise<Region[]> };
        formulas?: { run(page: PageCanvas, box: PaddleBox): Promise<FormulaReading> };
      };
    };
  };
};

/** What the hooks know about the page being read; null outside a call to the assisted reader. */
type PageState = {
  indra: readonly PlacedLine[];
  /** Indra's detector boxes on the page as given; reused while Paddle keeps the same frame and paints no formula over it. */
  boxes: readonly LineBox[];
  /** True when Paddle neither turned nor straightened the page, so Indra's boxes share its frame. */
  sameFrame: boolean;
  regions: readonly Region[];
  /** Formula boxes pix2text-mfr read on this page; their pixels are painted over before text is read. */
  formulasRead: PaddleBox[];
};

/** What the page reader already knows about a page when it hands it to Paddle. */
export type IndraReading = {
  /** Indra's lines, with text and confidence (indraPlacedLines). */
  lines: readonly PlacedLine[];
  /** Indra's detector boxes on the same image. */
  boxes: readonly LineBox[];
  /** Flatten the page first (page-curl.ts decides). */
  unwarp: boolean;
};

/** Reads a page with Paddle's document pipeline, helped by what Indra read. */
export type AssistedPaddle = (page: PageCanvas, indra: IndraReading) => Promise<DocumentResult>;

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
  return found.length === 1 ? found[0] : null;
}

/** True when pix2text-mfr's reading of this region would be replaced by Indra's line anyway. */
function indraHasFormula(page: PageState, box: PaddleBox): boolean {
  const region = page.regions.find((r) => r.box === box);
  if (region?.label !== "inline_formula") return false;
  const rect = rectOf(box);
  if (page.regions.some((r) => r.label === "table" && holdsCentre(rectOf(r.box), rect))) return false;
  const lines = page.indra.filter((l) => holdsCentre(l.rect, rect));
  return lines.length === 1 && INLINE_MATH.test(lines[0].text);
}

/**
 * Makes Paddle's document pipeline find text lines with `indra`'s detector, and
 * returns the reader that also routes recognition and formulas by Indra's page
 * reading. Paddle's own text step still runs around it (the filter for lines a
 * PDF text layer covers, right-to-left order, extra scripts). Paddle's own
 * detector still checks PDF text layers.
 */
export function installIndraAssist(paddle: PaddleOcrService, indra: IndraOcrService): AssistedPaddle {
  const p = paddle as unknown as PaddleInternals;
  const readText = p.readDocumentText;
  const pipeline = p.document?.pipeline;
  if (typeof readText !== "function" || typeof p.detector?.run !== "function" || typeof pipeline?.makeUpright !== "function" || typeof pipeline.stages?.layout?.run !== "function") {
    throw new Error("ppu-paddle-ocr changed: a private member the Indra assist needs is gone (readDocumentText, detector, document.pipeline.makeUpright or stages.layout)");
  }
  let page: PageState | null = null;

  const makeUpright = pipeline.makeUpright.bind(pipeline);
  pipeline.makeUpright = async (image, source, options) => {
    const upright = await makeUpright(image, source, options);
    if (page) page.sameFrame = upright.canvas === image;
    return upright;
  };
  const layout = pipeline.stages.layout;
  const runLayout = layout.run.bind(layout);
  layout.run = async (canvas) => {
    const regions = await runLayout(canvas);
    if (page) page.regions = regions;
    return regions;
  };
  const formulas = pipeline.stages.formulas;
  if (formulas) {
    const readFormula = formulas.run.bind(formulas);
    // An empty reading makes the pipeline read the region as text, which the
    // fusion then replaces with Indra's line.
    formulas.run = async (canvas, box) => {
      if (page?.sameFrame && indraHasFormula(page, box)) return { latex: "", confidence: 0 };
      const reading = await readFormula(canvas, box);
      if (page && reading.latex !== "") page.formulasRead.push(box);
      return reading;
    };
  }

  p.readDocumentText = async (canvas, known, hooks) => {
    // Paddle paints over the display formulas it read before it reads text,
    // and a fresh pass finds no lines there; the page reader's boxes still
    // have them. So they are reused only when nothing was painted.
    const reuse = page?.sameFrame && page.formulasRead.length === 0;
    const boxes: readonly LineBox[] = reuse && page ? page.boxes : await indra.detect(canvas as never);
    const detected = boxes.map(([x0, y0, x1, y1]) => ({ tight: { x0, y0, x1, y1 }, box: paddleBoxOf([x0, y0, x1, y1], canvas.width, canvas.height) }));
    const kept: Reading[] = [];
    let rest = detected.map((d) => d.box);
    if (page?.sameFrame && known.length === 0) {
      const state = page;
      const painted = state.formulasRead.map(rectOf);
      rest = [];
      for (const { tight, box } of detected) {
        const line = indraLineAt(tight, state.indra);
        const keep = line && line.conf >= KEEP_INDRA_MIN_CONFIDENCE && !line.text.includes("$") && !painted.some((f) => overlaps(f, line.rect));
        if (keep) kept.push({ text: line.text, box, confidence: line.conf });
        else rest.push(box);
      }
    }
    const detector = { run: async () => rest };
    const read = await readText.call(Object.create(p, { detector: { value: detector } }), canvas, known, hooks);
    return [...kept, ...read];
  };

  return async (canvas, { lines, boxes, unwarp }) => {
    page = { indra: lines, boxes, sameFrame: false, regions: [], formulasRead: [] };
    try {
      // An unwarped page gets a new canvas, so sameFrame turns false and
      // Indra's boxes, which belong to the curled page, are not used.
      return await paddle.recognizeDocument(canvas as never, { unwarp });
    } finally {
      page = null;
    }
  };
}
