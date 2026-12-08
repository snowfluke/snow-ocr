// Reads a file as text lines, with no layout: the basic OCR behind
// `recognize()` and `ocr()`, for screenshots, cards, forms and other images
// that are not document pages. Indra reads every line, with its own page
// orientation and tilt correction, and each line keeps Indra's confidence.
//
// ponytail: Indra alone. On document pages, Paddle's recognizer reading the
// lines below confidence 0.90 scored higher (bench/RESULTS.md), but
// ppu-paddle-ocr's public API cannot read given boxes yet; add that re-read
// when it can. No 2x upscale for tiny print either (page-reader.ts does it).
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import type { Rect } from "../fusion/geometry.ts";
import type { TextLine, TextPage } from "../page/types.ts";
import type { FileKind } from "../pool/messages.ts";
import { decodeImage } from "./file-reader.ts";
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
function timingsOf(page: IndraPage): Record<string, number> {
  const total = page.timings.total_ms;
  if (total === undefined) throw new Error("Indra returned a page without total_ms");
  const stages = Object.entries(page.timings).filter(([k]) => k !== "total_ms").map(([k, v]) => [k.replace(MS_SUFFIX, ""), Math.round(v)]);
  return { ...Object.fromEntries(stages), total: Math.round(total) };
}
/** Indra's reading of a page `width` x `height` as a text page on that page's pixels. */
export function textPageOf(page: IndraPage, width: number, height: number): TextPage {
  const lines: TextLine[] = page.lines.map((l) => ({
    text: l.text,
    box: boxOnInput({ x0: l.box[0], y0: l.box[1], x1: l.box[2], y1: l.box[3] }, page.rotation, width, height),
    confidence: l.conf,
  }));
  const confidence = lines.length ? lines.reduce((s, l) => s + l.confidence, 0) / lines.length : 0;
  return { lines, text: lines.map((l) => l.text).join("\n"), confidence, rotation: page.rotation, width, height, timings: timingsOf(page) };
}

/** The file's pages as text lines: one for an image, one per PDF page (or per page of `pdfPages`, numbers from 1). */
export async function* readLinesFile(indra: IndraOcrService, kind: FileKind, bytes: Uint8Array, pdfPages?: readonly number[]): AsyncGenerator<TextPage> {
  if (kind === "pdf") {
    for await (const { page, width, height } of indraPdfPages(indra, bytes, pdfPages)) yield textPageOf(page, width, height);
    return;
  }
  const canvas = await decodeImage(bytes);
  yield textPageOf(await indra.convert(canvas as never), canvas.width, canvas.height);
}
