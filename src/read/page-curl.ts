// Decides whether a page is curled enough to flatten before Paddle reads it.
// A camera angle or a tilt keeps straight text lines straight (a homography
// maps lines to lines); only a curled or bent page bows them. So the measure
// is the bow of the long lines Indra's detector finds: the ink's vertical centre in the middle
// third of a line against the straight line through its outer thirds.
//
// Flattening every page cost 2.4 points on flat pages and 3.0 on pages tilted
// 15 degrees; gated by this measure it cost nothing on flat pages and kept
// about half of its gain on photographed pages (bench/RESULTS.md, "Unwarp
// gate"). (ponytail: thresholds set on synthetic curl from bench/distort.ts;
// check them against real phone photos.)
import type { Canvas } from "@napi-rs/canvas";
import type { LineBox } from "../engines/indra.ts";

/** Median bow, in line heights, above which a page counts as curled. */
export const CURLED_MIN_BOW = 0.04;
/**
 * Fewer long lines than this give no reliable median, and such a page is not
 * flattened: the ink's centre moves with the letters, so a slide with four
 * lines of large type measured 0.047 when flat. Slides lost little as photos.
 */
const MIN_LONG_LINES = 8;
/** A line counts when it is at least this many times as wide as it is tall, and this share of the page wide. */
const LONG_LINE_ASPECT = 8;
const LONG_LINE_PAGE_SHARE = 0.2;
/** A third of a line with less contrast than this between its darkest and lightest pixel holds no ink. */
const MIN_INK_CONTRAST = 40;

type Gray = { data: Uint8Array; width: number };

function grayOf(canvas: Canvas, x0: number, y0: number, w: number, h: number): Gray {
  const px = canvas.getContext("2d").getImageData(x0, y0, w, h).data;
  const data = new Uint8Array(w * h);
  for (let i = 0; i < data.length; i++) data[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
  return { data, width: w };
}

/** Darkness-weighted mean row of the ink in columns [x0, x1); null when the columns hold no ink. */
function inkRow({ data, width }: Gray, x0: number, x1: number): number | null {
  const rows = data.length / width;
  let lo = 255, hi = 0;
  for (let y = 0; y < rows; y++) for (let x = x0; x < x1; x++) {
    const g = data[y * width + x];
    if (g < lo) lo = g;
    if (g > hi) hi = g;
  }
  if (hi - lo < MIN_INK_CONTRAST) return null;
  const cut = (lo + hi) / 2;
  let sum = 0, mass = 0;
  for (let y = 0; y < rows; y++) for (let x = x0; x < x1; x++) {
    const d = cut - data[y * width + x];
    if (d > 0) (sum += d * y), (mass += d);
  }
  return mass > 0 ? sum / mass : null;
}

/** Signed median bow of the page's long lines in line heights; null when too few long lines carry ink. */
export function medianLineBow(canvas: Canvas, boxes: readonly LineBox[]): number | null {
  const bows: number[] = [];
  for (const [bx0, by0, bx1, by1] of boxes) {
    const x0 = Math.max(0, Math.floor(bx0)), x1 = Math.min(canvas.width, Math.ceil(bx1));
    const y0 = Math.max(0, Math.floor(by0)), y1 = Math.min(canvas.height, Math.ceil(by1));
    const w = x1 - x0, h = y1 - y0;
    if (h < 6 || w < LONG_LINE_ASPECT * h || w < LONG_LINE_PAGE_SHARE * canvas.width) continue;
    const gray = grayOf(canvas, x0, y0, w, h);
    const third = Math.floor(w / 3);
    const l = inkRow(gray, 0, third), m = inkRow(gray, third, 2 * third), r = inkRow(gray, 2 * third, w);
    if (l === null || m === null || r === null) continue;
    bows.push((m - (l + r) / 2) / h);
  }
  if (bows.length < MIN_LONG_LINES) return null;
  bows.sort((a, b) => a - b);
  return bows[Math.floor(bows.length / 2)];
}

/** True when the page's text lines bow enough that flattening the page is worth its cost. */
export function isCurled(canvas: Canvas, boxes: readonly LineBox[]): boolean {
  const bow = medianLineBow(canvas, boxes);
  return bow !== null && Math.abs(bow) > CURLED_MIN_BOW;
}
