// Measures how much text lines bow on each page, to decide when unwarping is
// worth running. A camera angle or a tilt keeps straight lines straight (a
// homography maps lines to lines); only a curled page bends them. For each long
// line Indra detects, the ink's vertical centre in the middle third is compared
// with the straight line through the outer thirds.
// Usage: bun bench/curl-gate.ts <flat|rot15|persp|photo> -> bench/out/curl/<kind>.json
// (throwaway measurement script)
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MIN_TILT_DEGREES, untilted } from "../src/engines/indra.ts";
import { distortedPath } from "./distort.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const kind = process.argv[2];
const session = { executionProviders: ["cpu"], intraOpNumThreads: 4, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" as const } } }, onSessionFallback: () => {} };
const indra = new IndraOcrService({ session });
await indra.initialize();

/** Darkness-weighted mean row of the ink in columns [x0, x1) of rows [y0, y1). */
function inkRow(gray: Uint8Array, w: number, x0: number, x1: number, y0: number, y1: number): number | null {
  let sum = 0, mass = 0, lo = 255, hi = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const g = gray[y * w + x]; if (g < lo) lo = g; if (g > hi) hi = g; }
  if (hi - lo < 40) return null; // no ink contrast in this part
  const cut = (lo + hi) / 2;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const d = cut - gray[y * w + x]; if (d > 0) { sum += d * y; mass += d; } }
  return mass > 0 ? sum / mass : null;
}

function bows(canvas: Canvas, boxes: readonly (readonly number[])[]): number[] {
  const { width: w, height: h } = canvas;
  const px = canvas.getContext("2d").getImageData(0, 0, w, h).data;
  const gray = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) gray[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;
  const out: number[] = [];
  for (const [bx0, by0, bx1, by1] of boxes) {
    const x0 = Math.max(0, Math.floor(bx0)), x1 = Math.min(w, Math.ceil(bx1)), y0 = Math.max(0, Math.floor(by0)), y1 = Math.min(h, Math.ceil(by1));
    const lw = x1 - x0, lh = y1 - y0;
    if (lh < 6 || lw < 8 * lh || lw < 0.2 * w) continue; // long lines only
    const t = Math.floor(lw / 3);
    const l = inkRow(gray, w, x0, x0 + t, y0, y1), m = inkRow(gray, w, x0 + t, x0 + 2 * t, y0, y1), r = inkRow(gray, w, x0 + 2 * t, x1, y0, y1);
    if (l === null || m === null || r === null) continue;
    out.push((m - (l + r) / 2) / lh);
  }
  return out;
}

const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : 0; };
const { items } = await loadBench();
const out: Record<string, { lines: number; medianBow: number; medianAbsBow: number }> = {};
for (const it of items) {
  const file = kind === "flat" ? pageImage(it.input.src) : distortedPath(kind as never, it.input.src);
  const img = await loadImage(file);
  let canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  // Same order as readPage: a tilted page is straightened first.
  const page = await indra.convert(canvas as never);
  if (page.rotation === 0 && Math.abs(page.skew) >= MIN_TILT_DEGREES) canvas = (await untilted(canvas, page.skew)) as typeof canvas;
  const b = bows(canvas, await indra.detect(canvas as never));
  out[it.id] = { lines: b.length, medianBow: median(b), medianAbsBow: median(b.map(Math.abs)) };
}
await mkdir(path.join(import.meta.dir, "out/curl"), { recursive: true });
await Bun.write(path.join(import.meta.dir, `out/curl/${kind}.json`), JSON.stringify(out));
await indra.destroy();
console.log(kind, "done");
