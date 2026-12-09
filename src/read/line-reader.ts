// Reads a file as text lines, with no layout: the basic OCR behind
// `recognize()` and `ocr()`, for screenshots, cards, forms and other images
// that are not document pages. Indra reads every line, with its own page
// orientation and tilt correction, and each line keeps Indra's confidence. A
// bent photo is flattened by ArbDR first, by the rule document reads use
// (page-curl.ts), and its boxes are mapped back to the photo.
//
// ponytail: Indra alone. On document pages, Paddle's recognizer reading the
// lines below confidence 0.90 scored higher (bench/RESULTS.md), but
// ppu-paddle-ocr's public API cannot read given boxes yet (ppu-paddle-ocr
// #186); add that re-read when it can. PDF pages are not flattened, because
// Indra renders them inside convertPdf. No 2x upscale for tiny print
// (page-reader.ts does it).
import type { Canvas } from "@napi-rs/canvas";
import type { Page as IndraPage } from "ppu-indra-ocr";
import type { Rect } from "../fusion/geometry.ts";
import type { TextLine, TextPage } from "../page/types.ts";
import type { FileKind } from "../pool/messages.ts";
import { boxOnInput } from "../engines/indra.ts";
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
 * Indra found turned `rotation` degrees.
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

/** One image read as text lines: flattened first when it is a bent photo. */
async function readLinesImage(e: Engines, input: Canvas): Promise<TextPage> {
  const first = await e.indra.convert(input as never);
  const { width, height } = input;
  const t = performance.now();
  const flat = await flattenIfBent(e.flattener, e.indra, input, first);
  const ms = Math.round(performance.now() - t);
  const read = timingsOf(first).total;
  if (!flat) return textPageOf(first, width, height, first.rotation, turnedBack(first, width, height), { ...timingsOf(first), bend: ms, total: read + ms });
  // Indra's frame -> the flattened page -> the image as given.
  const onFlat = turnedBack(flat.page, flat.canvas.width, flat.canvas.height);
  return textPageOf(flat.page, width, height, first.rotation, (b) => flat.toGiven(onFlat(b)), { read, flatten: ms, total: read + ms });
}

/** The file's pages as text lines: one for an image, one per PDF page (or per page of `pdfPages`, numbers from 1). */
export async function* readLinesFile(e: Engines, kind: FileKind, bytes: Uint8Array, pdfPages?: readonly number[]): AsyncGenerator<TextPage> {
  if (kind === "pdf") {
    for await (const { page, width, height } of indraPdfPages(e.indra, bytes, pdfPages)) yield textPageOf(page, width, height, page.rotation, turnedBack(page, width, height), timingsOf(page));
    return;
  }
  yield await readLinesImage(e, await decodeImage(bytes));
}
