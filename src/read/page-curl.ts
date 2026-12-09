// When snow-ocr flattens a photo, before the page is read: with ArbDR in its
// fast mode, through ppu-paddle-ocr's unwarping (#183). Document reads and
// text-line reads both go through flattenIfBent.
//
// ArbDR's own measure decides: after its first stage has normalized the
// page's scale and rotation, its second stage predicts the page's bend as a
// control grid, and a flat page's grid is a straight lattice. A page is
// flattened when the bend is above FLATTENING.flatLimitDegrees. A page Indra
// found turned a quarter is measured upright: on the 126 portrait DocUNet
// photos turned a quarter, as phone photos taken sideways, that read 0.8358
// against 0.4542. Flattening such pages as given, sideways, had lost 10.8
// points.
//
// Measured with each set read as given and after ArbDR (bench/RESULTS.md,
// "ArbDR"): flat pages a median bend of 0.7 degrees, DocUNet photos 3.9.
// The rule flattened none of the 86 Benchmars pages and none of the 175
// held-out pages, and took the 130 DocUNet photos from 0.5395 to 0.8373 word
// F1 against the scans' reading. Flattening every page cost the 86 Benchmars
// pages 1.2 points. UVDoc on every photo gave 0.7794, and its grid counted a
// tilted page as bent.
//
// A landscape page is turned a quarter to ArbDR's portrait shape. Its bend
// does not tell a photo from a flat slide (slides measured up to 9.4
// degrees, the four DocUNet landscape photos 2.4 to 7.4), so Indra reads the
// flattened page too, and it is kept only when Indra's unsure share falls to
// LANDSCAPE_UNSURE_LEFT of the page as given or less (bench/RESULTS.md,
// "landscape photos").
import type { Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import type { UnwarpMapping, UnwarpResult } from "ppu-paddle-ocr";
import { boxOnInput, uprightQuarter } from "../engines/indra.ts";
import type { Flattening } from "../engines/paddle.ts";
import type { Rect } from "../fusion/geometry.ts";

/**
 * The flatten rule as ppu-paddle-ocr's unwarping options. `skipLandscape`
 * stays on: a landscape page reaches ArbDR only turned to portrait.
 */
export const FLATTENING: Flattening = { method: "arbdr", flatLimitDegrees: 2, skipLandscape: true };

/**
 * A flattened landscape page is kept when Indra's unsure share (1 - mean line
 * confidence) is at most this share of the page's as given. The four DocUNet
 * landscape photos kept 0.03 to 0.23 of it (word F1 0.05-0.76 -> 0.89-1.00);
 * every flat page that flattening read worse kept 0.53 or more. Two flat
 * pages under 0.3 read as well or better (0.18, 0.27). Four photos is a small
 * set: the next real landscape photos should check the limit.
 */
export const LANDSCAPE_UNSURE_LEFT = 0.3;

/** ppu-paddle-ocr's unwarping stage with FLATTENING, open for as long as the engines are. */
export type Flattener = {
  unwarp(page: Canvas): Promise<UnwarpResult>;
  close(): Promise<void>;
};

/** A page ArbDR flattened, as snow-ocr reads it. */
export type Flattened = {
  /** The flattened page, upright as Indra found the page (a landscape page is turned back after ArbDR). */
  canvas: Canvas;
  /** Indra's reading of `canvas`. */
  page: IndraPage;
  /** A box on `canvas` mapped back to the page as given. */
  toGiven(box: Rect): Rect;
};

const unsure = (p: IndraPage) => (p.lines.length ? 1 - p.lines.reduce((s, l) => s + l.conf, 0) / p.lines.length : 0);
const rectOf = (b: { x: number; y: number; width: number; height: number }): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height });
/** A box on the flattened page mapped to the page ArbDR was given. */
const toSource = (mapping: UnwarpMapping, b: Rect): Rect => rectOf(mapping.boxToSource({ x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 }));

/**
 * `input` flattened and read by Indra when ArbDR measures it bent; null when
 * the page is flat, upside down (no test set has an upside-down photo), or a
 * landscape page Indra does not read better flattened. `first` is Indra's
 * reading of `input`.
 */
export async function flattenIfBent(flattener: Flattener, indra: IndraOcrService, input: Canvas, first: IndraPage): Promise<Flattened | null> {
  const { width, height } = input;
  const read = async (canvas: Canvas, toGiven: (b: Rect) => Rect): Promise<Flattened> => ({ canvas, page: await indra.convert(canvas as never), toGiven });

  if (first.rotation === 90 || first.rotation === 270) {
    const quarter = first.rotation;
    const r = await flattener.unwarp(uprightQuarter(input, quarter));
    if (r.status !== "unwarped") return null;
    return read(r.canvas as unknown as Canvas, (b) => boxOnInput(toSource(r.mapping, b), quarter, width, height));
  }
  if (first.rotation !== 0) return null;
  if (width <= height) {
    const r = await flattener.unwarp(input);
    if (r.status !== "unwarped") return null;
    return read(r.canvas as unknown as Canvas, (b) => toSource(r.mapping, b));
  }
  // Landscape: a quarter clockwise to portrait for ArbDR, then the flattened page a quarter back.
  const r = await flattener.unwarp(uprightQuarter(input, 90));
  if (r.status !== "unwarped") return null;
  const flat = r.canvas as unknown as Canvas;
  const back = uprightQuarter(flat, 270);
  const flattened = await read(back, (b) => boxOnInput(toSource(r.mapping, boxOnInput(b, 270, flat.width, flat.height)), 90, width, height));
  return unsure(first) > 0 && unsure(flattened.page) <= LANDSCAPE_UNSURE_LEFT * unsure(first) ? flattened : null;
}
