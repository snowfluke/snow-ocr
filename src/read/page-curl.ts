// When snow-ocr flattens a photo, before the page is read: with ArbDR in its
// fast mode, through ppu-paddle-ocr's unwarping (#183). Document reads and
// text-line reads both go through flattenIfBent.
//
// ArbDR's own measures decide: its first stage finds the page in the photo and
// normalizes its scale and rotation, its second stage predicts the page's bend
// as a control grid, and a flat page's grid is a straight lattice. A portrait
// page is flattened when the bend is above FLAT_MAX_BEND, or when the page
// covers less than PHOTO_MAX_COVERAGE of the image and what lies around it is
// darker than its paper (PHOTO_MIN_CONTRAST): a photo of a flat page with the
// desk around it, often turned and seen at an angle, which Indra cannot
// measure a tilt on (bench/RESULTS.md, "skewed photos read almost
// blank"; on the design half of Real5-OmniDocBench +17.45 page-points on 693
// photos, -0.08 on 260 digital pages). A page Indra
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
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import type { UnwarpMapping } from "ppu-paddle-ocr";
import { boxOnInput, uprightQuarter } from "../engines/indra.ts";
import type { Flattening, PaddleStages } from "../engines/paddle.ts";
import type { Rect } from "../fusion/geometry.ts";

/**
 * ppu-paddle-ocr's unwarping options. ArbDR flattens every page it is given
 * (flatLimitDegrees 0), so the mapping is there to measure the page's
 * coverage; takesFlattening then decides. `skipLandscape` stays on: a
 * landscape page reaches ArbDR only turned to portrait.
 */
export const FLATTENING: Flattening = { method: "arbdr", flatLimitDegrees: 0, skipLandscape: true };

/** ArbDR bend, in degrees, above which a page counts as bent: flat pages measure a median 0.7, DocUNet photos 3.9. */
export const FLAT_MAX_BEND = 2;
/**
 * Share of the image the page covers below which the image shows background
 * around the page. The value of the 2026-12-08 gate (FLATTEN_MAX_COVERAGE,
 * commit c069179); digital pages measure a median 1.00, Real5 photos 0.60-0.75.
 */
export const PHOTO_MAX_COVERAGE = 0.9;

type Size = { width: number; height: number };

/** Share of the photo inside the flattened page's corners, mapped back to the photo. */
export function pageCoverage(mapping: Pick<UnwarpMapping, "pointToSource">, page: Size, photo: Size): number {
  const corners = pageQuad(mapping, page);
  let twice = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length];
    twice += a.x * b.y - b.x * a.y;
  }
  return Math.abs(twice) / 2 / (photo.width * photo.height);
}

/**
 * Brightness, in 0-255 luma, by which the page's paper is above what lies
 * outside the page, below which the outside counts as the page's own margin.
 * A PDF render's margin is its paper (0 on nearly every digital page of the
 * design half); a desk or wall around a photographed page measured a median
 * 60 to 94. Any value from 5 to 20 kept 503 to 510 of 512 design photos and 8
 * to 11 of 73 digital pages (bench/RESULTS.md, "background around the page").
 */
export const PHOTO_MIN_CONTRAST = 10;
/** Rows of the small copy the background is measured on. */
const CONTRAST_ROWS = 256;

type Point = { x: number; y: number };

function insideQuad(p: Point, q: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    if (q[i].y > p.y !== q[j].y > p.y && p.x < ((q[j].x - q[i].x) * (p.y - q[i].y)) / (q[j].y - q[i].y) + q[i].x) inside = !inside;
  }
  return inside;
}

const quantile = (v: number[], p: number) => v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];

/**
 * The page's paper brightness (90th percentile luma inside `quad`) minus the
 * median luma outside it, on a copy CONTRAST_ROWS tall; null when nothing of
 * the image lies outside the page.
 */
export function backgroundContrast(image: Canvas, quad: readonly Point[]): number | null {
  const scale = CONTRAST_ROWS / image.height;
  const w = Math.max(1, Math.round(image.width * scale));
  const small = createCanvas(w, CONTRAST_ROWS);
  small.getContext("2d").drawImage(image, 0, 0, w, CONTRAST_ROWS);
  const px = small.getContext("2d").getImageData(0, 0, w, CONTRAST_ROWS).data;
  const q = quad.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  const outside: number[] = [], inside: number[] = [];
  for (let y = 0; y < CONTRAST_ROWS; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const luma = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
      (insideQuad({ x: x + 0.5, y: y + 0.5 }, q) ? inside : outside).push(luma);
    }
  }
  if (!outside.length || !inside.length) return null;
  return quantile(inside, 0.9) - quantile(outside, 0.5);
}

/** The flattened page's corners on the image ArbDR was given. */
export function pageQuad(mapping: Pick<UnwarpMapping, "pointToSource">, page: Size): Point[] {
  return [[0, 0], [page.width - 1, 0], [page.width - 1, page.height - 1], [0, page.height - 1]].map(([x, y]) => mapping.pointToSource(x, y));
}

/**
 * True when a portrait page ArbDR measured is to be read flattened: bent, or a
 * photo of a page with a darker background around it. Coverage alone took PDF
 * renders with white margins too, and cost about 3.3 Benchmars page-points.
 */
export function takesFlattening(m: { bend: number; coverage: number; contrast: number | null }): boolean {
  if (m.bend > FLAT_MAX_BEND) return true;
  return m.coverage < PHOTO_MAX_COVERAGE && m.contrast !== null && m.contrast > PHOTO_MIN_CONTRAST;
}

/**
 * A flattened landscape page is kept when Indra's unsure share (1 - mean line
 * confidence) is at most this share of the page's as given. The four DocUNet
 * landscape photos kept 0.03 to 0.23 of it (word F1 0.05-0.76 -> 0.89-1.00);
 * every flat page that flattening read worse kept 0.53 or more. Two flat
 * pages under 0.3 read as well or better (0.18, 0.27). Four photos is a small
 * set: the next real landscape photos should check the limit.
 */
export const LANDSCAPE_UNSURE_LEFT = 0.3;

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
 * `input` flattened and read by Indra when ArbDR measures it bent, or, for a
 * portrait page, as a photo with background around the page; null when the
 * page is flat and fills the image, upside down (no test set has an
 * upside-down photo), or a landscape page Indra does not read better flattened. `first` is Indra's
 * reading of `input`.
 */
export async function flattenIfBent(flattener: Pick<PaddleStages, "unwarp">, indra: IndraOcrService, input: Canvas, first: IndraPage): Promise<Flattened | null> {
  const { width, height } = input;
  const read = async (canvas: Canvas, toGiven: (b: Rect) => Rect): Promise<Flattened> => ({ canvas, page: await indra.convert(canvas as never), toGiven });

  if (first.rotation === 90 || first.rotation === 270) {
    const quarter = first.rotation;
    const r = await flattener.unwarp(uprightQuarter(input, quarter));
    if (r.status !== "unwarped" || r.distortion <= FLAT_MAX_BEND) return null;
    return read(r.canvas as unknown as Canvas, (b) => boxOnInput(toSource(r.mapping, b), quarter, width, height));
  }
  if (first.rotation !== 0) return null;
  if (width <= height) {
    const r = await flattener.unwarp(input);
    if (r.status !== "unwarped") return null;
    const flat = r.canvas as unknown as Canvas;
    const contrast = backgroundContrast(input, pageQuad(r.mapping, flat));
    if (!takesFlattening({ bend: r.distortion, coverage: pageCoverage(r.mapping, flat, input), contrast })) return null;
    return read(flat, (b) => toSource(r.mapping, b));
  }
  // Landscape: a quarter clockwise to portrait for ArbDR, then the flattened page a quarter back.
  const r = await flattener.unwarp(uprightQuarter(input, 90));
  if (r.status !== "unwarped" || r.distortion <= FLAT_MAX_BEND) return null;
  const flat = r.canvas as unknown as Canvas;
  const back = uprightQuarter(flat, 270);
  const flattened = await read(back, (b) => boxOnInput(toSource(r.mapping, boxOnInput(b, 270, flat.width, flat.height)), 90, width, height));
  return unsure(first) > 0 && unsure(flattened.page) <= LANDSCAPE_UNSURE_LEFT * unsure(first) ? flattened : null;
}
