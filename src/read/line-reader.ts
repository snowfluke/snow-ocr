// Reads a file as text lines, with no layout: the basic OCR behind
// `recognize()` and `ocr()`, for screenshots, cards, forms and other images
// that are not document pages.
//
// 1. Paddle's page orientation classifier turns a page given sideways upright.
// 2. Indra reads the page: tilt, lines, confidence.
// 3. A bent photo is flattened by ArbDR, by the rule document reads use
//    (page-curl.ts), and Indra reads it again.
// 4. Paddle's recognizer reads again the lines Indra read below confidence
//    0.90, at Indra's boxes, with Indra's word breaks moved in.
// 5. Every box goes back through the flattening and the turns to the image
//    as given.
//
// Measured on text lines (`bun bench/run-lines.ts`, bench/RESULTS.md, "text
// lines"), word F1 against Indra alone: orientation +1.1 points on pages
// turned 90 degrees; the Paddle re-read with word breaks +0.71 on the 86
// Benchmars originals, +0.81 on the DocUNet photos, +1.52 on the turned
// pages, and -1.73 on the synthetic photos (blur, curl, perspective), where
// no confidence gate separated the pages it helped from those it hurt. It
// stays on for the three sets it wins (decided 2026-12-09).
//
// ponytail: PDF pages are neither turned, flattened nor read again by Paddle,
// because Indra renders them inside convertPdf; rendering them here would
// cover it. No 2x upscale for tiny print (page-reader.ts does it).
import type { Canvas } from "@napi-rs/canvas";
import type { Page as IndraPage } from "ppu-indra-ocr";
import type { Rect } from "../fusion/geometry.ts";
import type { TextLine, TextPage } from "../page/types.ts";
import type { FileKind } from "../pool/messages.ts";
import { boxOnInput, MIN_TILT_DEGREES, uprightQuarter, uprightTurn } from "../engines/indra.ts";
import { INLINE_MATH, KEEP_INDRA_MIN_CONFIDENCE, paddleBoxOf } from "../engines/indra-assist.ts";
import { fixWordBreaks } from "../fusion/word-breaks.ts";
import { decodeImage } from "./file-reader.ts";
import { flattenIfBent } from "./page-curl.ts";
import type { Engines } from "./page-reader.ts";
import { indraPdfPages } from "./pdf-reader.ts";

const MS_SUFFIX = /_ms$/;

/**
 * Indra's per-page stage times, as whole milliseconds with `total`. Indra's
 * own, because a PDF's pages come back together: a clock around each page
 * would give the first page the time of all of them.
 */
function timingsOf(page: IndraPage): Record<string, number> & { total: number } {
  const total = page.timings.total_ms;
  if (total === undefined) throw new Error("Indra returned a page without total_ms");
  const stages = Object.entries(page.timings).filter(([k]) => k !== "total_ms").map(([k, v]) => [k.replace(MS_SUFFIX, ""), Math.round(v)]);
  return { ...Object.fromEntries(stages), total: Math.round(total) };
}
/**
 * Indra's reading of a page as a text page. `toGiven` takes a box on the
 * upright page Indra read to the page as given, `width` x `height`, which
 * is turned `rotation` degrees (snow-ocr's count, uprightTurn).
 */
function textPageOf(page: IndraPage, width: number, height: number, rotation: number, toGiven: (box: Rect) => Rect, timings: Record<string, number>): TextPage {
  const lines: TextLine[] = page.lines.map((l) => ({
    text: l.text,
    box: toGiven({ x0: l.box[0], y0: l.box[1], x1: l.box[2], y1: l.box[3] }),
    confidence: l.conf,
  }));
  const confidence = lines.length ? lines.reduce((s, l) => s + l.confidence, 0) / lines.length : 0;
  return { lines, text: lines.map((l) => l.text).join("\n"), confidence, rotation, width, height, timings };
}

const turnedBack = (page: IndraPage, width: number, height: number) => (box: Rect) => boxOnInput(box, page.rotation, width, height);

/**
 * `page` with the lines Indra was unsure of read again by Paddle's recognizer
 * at Indra's boxes, padded as Paddle's detector pads, and Paddle's reading
 * kept where Paddle is surer of the line. A line with inline math
 * keeps Indra's reading: Paddle's recognizer has no math. Only when Indra's
 * boxes are on `canvas`: not turned, tilted or read in vertical columns.
 */
async function withPaddleReread(e: Engines, canvas: Canvas, page: IndraPage): Promise<IndraPage> {
  if (page.rotation !== 0 || Math.abs(page.skew) >= MIN_TILT_DEGREES || page.vertical) return page;
  const unsure = page.lines.flatMap((l, i) => (l.conf < KEEP_INDRA_MIN_CONFIDENCE && !INLINE_MATH.test(l.text) ? [i] : []));
  if (!unsure.length) return page;
  const read = await e.stages.recognizeBoxes(canvas, unsure.map((i) => paddleBoxOf(page.lines[i]!.box, canvas.width, canvas.height)));
  const lines = [...page.lines];
  unsure.forEach((i, k) => {
    const r = read[k]!;
    // Paddle merges and splits words; Indra's word breaks are moved into its reading, as in document reads.
    if (r.text.trim()) lines[i] = { ...lines[i]!, text: fixWordBreaks(r.text, lines[i]!.text), conf: r.confidence };
  });
  return { ...page, lines };
}

/**
 * Paddle's document pipeline turns a page only at this classifier confidence
 * or more; text-line reads use the same bar. Its half turns are left to Indra,
 * as the pipeline keeps a half turn only when the page reads better turned.
 */
const ORIENT_MIN_CONFIDENCE = 0.6;

/** One upright image read as text lines: flattened first when it is a bent photo. Boxes are on `input`. */
async function readLinesUpright(e: Engines, input: Canvas): Promise<TextPage> {
  const first = await e.indra.convert(input as never);
  const { width, height } = input;
  const t = performance.now();
  const flat = await flattenIfBent(e.stages, e.indra, input, first);
  const ms = Math.round(performance.now() - t);
  const read = timingsOf(first).total;
  const t2 = performance.now();
  const page = await withPaddleReread(e, flat?.canvas ?? input, flat?.page ?? first);
  const paddle = Math.round(performance.now() - t2);
  if (!flat) return textPageOf(page, width, height, uprightTurn(first.rotation), turnedBack(first, width, height), { ...timingsOf(first), bend: ms, paddle, total: read + ms + paddle });
  // Indra's frame -> the flattened page -> the image as given.
  const onFlat = turnedBack(flat.page, flat.canvas.width, flat.canvas.height);
  return textPageOf(page, width, height, uprightTurn(first.rotation), (b) => flat.toGiven(onFlat(b)), { read, flatten: ms, paddle, total: read + ms + paddle });
}

/**
 * One image read as text lines. Paddle's page orientation classifier (right
 * on 99.4% of 344 turned pages, Indra on 91.9%) turns a page given sideways
 * upright first; the boxes are then turned back to the image as given.
 */
async function readLinesImage(e: Engines, given: Canvas): Promise<TextPage> {
  const t = performance.now();
  const o = await e.stages.orient(given);
  const orient = Math.round(performance.now() - t);
  // Paddle counts the counter-clockwise turn that makes the page upright; uprightQuarter takes Indra's count.
  const turn = o.confidence >= ORIENT_MIN_CONFIDENCE && (o.rotation === 90 || o.rotation === 270) ? (o.rotation === 90 ? 270 : 90) : null;
  if (!turn) {
    const page = await readLinesUpright(e, given);
    return { ...page, timings: { orient, ...page.timings, total: page.timings.total! + orient } };
  }
  const page = await readLinesUpright(e, uprightQuarter(given, turn));
  const lines = page.lines.map((l) => ({ ...l, box: boxOnInput(l.box, turn, given.width, given.height) }));
  return { ...page, lines, rotation: (page.rotation + o.rotation) % 360, width: given.width, height: given.height, timings: { orient, ...page.timings, total: page.timings.total! + orient } };
}

/** The file's pages as text lines: one for an image, one per PDF page (or per page of `pdfPages`, numbers from 1). */
export async function* readLinesFile(e: Engines, kind: FileKind, bytes: Uint8Array, pdfPages?: readonly number[]): AsyncGenerator<TextPage> {
  if (kind === "pdf") {
    for await (const { page, width, height } of indraPdfPages(e.indra, bytes, pdfPages)) yield textPageOf(page, width, height, uprightTurn(page.rotation), turnedBack(page, width, height), timingsOf(page));
    return;
  }
  yield await readLinesImage(e, await decodeImage(bytes));
}
