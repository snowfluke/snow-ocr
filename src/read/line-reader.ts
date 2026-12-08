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
import { decodeImage } from "./file-reader.ts";
import { flattenIfBent } from "./page-curl.ts";
import type { Engines } from "./page-reader.ts";
import { indraPdfPages } from "./pdf-reader.ts";

/**
 * `box` on the upright page Indra read mapped back to the page as given,
 * `width` x `height`. Indra's `rotation` is how far the page as given is
 * turned counter-clockwise from upright, so the box is turned that way too.
 * The inverse of uprightQuarter (engines/indra.ts).
 */
export function boxOnInput(box: Rect, rotation: number, width: number, height: number): Rect {
  switch (rotation) {
    case 0:
      return box;
    case 90:
      return { x0: box.y0, y0: height - box.x1, x1: box.y1, y1: height - box.x0 };
    case 180:
      return { x0: width - box.x1, y0: height - box.y1, x1: width - box.x0, y1: height - box.y0 };
    case 270:
      return { x0: width - box.y1, y0: box.x0, x1: width - box.y0, y1: box.x1 };
    default:
      throw new RangeError(`Indra turned a page ${rotation} degrees; only quarter turns are known`);
  }
}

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
  let t = performance.now();
  const flat = await flattenIfBent(e.flattener, input, first.rotation);
  const bend = Math.round(performance.now() - t);
  if (!flat) return textPageOf(first, width, height, first.rotation, turnedBack(first, width, height), { ...timingsOf(first), bend, total: timingsOf(first).total + bend });

  t = performance.now();
  const page = await e.indra.convert(flat.canvas as never);
  const onFlat = turnedBack(page, flat.canvas.width, flat.canvas.height);
  // Flattened page -> the page ArbDR was given (upright) -> the image as given.
  const toGiven = (box: Rect): Rect => {
    const b = onFlat(box);
    const s = flat.mapping.boxToSource({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 });
    return boxOnInput({ x0: s.x, y0: s.y, x1: s.x + s.width, y1: s.y + s.height }, flat.quarter ?? 0, width, height);
  };
  const flatten = Math.round(performance.now() - t);
  const read = timingsOf(first).total;
  return textPageOf(page, width, height, first.rotation, toGiven, { read, bend, flatten, total: read + bend + flatten });
}

/** The file's pages as text lines: one for an image, one per PDF page (or per page of `pdfPages`, numbers from 1). */
export async function* readLinesFile(e: Engines, kind: FileKind, bytes: Uint8Array, pdfPages?: readonly number[]): AsyncGenerator<TextPage> {
  if (kind === "pdf") {
    for await (const { page, width, height } of indraPdfPages(e.indra, bytes, pdfPages)) yield textPageOf(page, width, height, page.rotation, turnedBack(page, width, height), timingsOf(page));
    return;
  }
  yield await readLinesImage(e, await decodeImage(bytes));
}
