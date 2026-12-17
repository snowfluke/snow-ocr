// Experiment: what lies outside the page ArbDR finds in an image. A PDF render's margin is the
// page's own paper; a photo shows a desk, a wall or a screen around the page. Per page: ArbDR's
// bend and coverage (as bench/force-flatten.ts and src/read/page-curl.ts), and, on a copy of the
// image ROWS pixels tall, the outside's median luma, luma spread (interquartile range) and mean
// saturation, the paper's luma (90th percentile inside the page) and the outside's share of the image.
// Usage: BENCH=<set> IMG=<dir> FRAME_OUT=<file> [SHARD=k/n] bun bench/measure-frame.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import type { UnwarpResult } from "ppu-paddle-ocr";
import { openPaddle } from "../src/engines/paddle.ts";
import { uprightQuarter } from "../src/engines/indra.ts";
import { backgroundContrast, pageCoverage, pageQuad } from "../src/read/page-curl.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const ROWS = 256;
const out = process.env.FRAME_OUT;
if (!out) throw new Error("set FRAME_OUT");
const paddle = await openPaddle({ executionProviders: ["cpu"], intraOpNumThreads: 2, interOpNumThreads: 1 } as never, null, { method: "arbdr", flatLimitDegrees: 0, skipLandscape: true });

type Point = { x: number; y: number };
const inside = (p: Point, q: Point[]) => {
  let c = false;
  for (let i = 0, j = q.length - 1; i < q.length; j = i++) {
    if (q[i].y > p.y !== q[j].y > p.y && p.x < ((q[j].x - q[i].x) * (p.y - q[i].y)) / (q[j].y - q[i].y) + q[i].x) c = !c;
  }
  return c;
};
const quantile = (v: number[], p: number) => (v.length ? v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))] : NaN);

/** Luma and saturation statistics outside and inside the page quad, on a small copy of `img`. */
function frameStats(img: Canvas, quad: Point[]) {
  const scale = ROWS / img.height;
  const w = Math.max(1, Math.round(img.width * scale));
  const small = createCanvas(w, ROWS);
  small.getContext("2d").drawImage(img, 0, 0, w, ROWS);
  const px = small.getContext("2d").getImageData(0, 0, w, ROWS).data;
  const q = quad.map((p) => ({ x: p.x * scale, y: p.y * scale }));
  const outL: number[] = [], inL: number[] = [];
  let outSat = 0;
  for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4, r = px[i], g = px[i + 1], b = px[i + 2];
      const l = 0.299 * r + 0.587 * g + 0.114 * b;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (inside({ x: x + 0.5, y: y + 0.5 }, q)) inL.push(l);
      else { outL.push(l); outSat += mx ? (mx - mn) / mx : 0; }
    }
  }
  return {
    outsideShare: outL.length / (w * ROWS),
    outsideLuma: quantile(outL, 0.5),
    outsideSpread: quantile(outL, 0.75) - quantile(outL, 0.25),
    outsideSaturation: outL.length ? outSat / outL.length : NaN,
    paperLuma: quantile(inL, 0.9),
  };
}

const { items } = await loadBench();
const rows = [];
for (const it of items) {
  const img = await loadImage(await readFile(pageImage(it.input.src)));
  const photo = createCanvas(img.width, img.height);
  photo.getContext("2d").drawImage(img, 0, 0);
  const landscape = photo.width > photo.height;
  const given = landscape ? uprightQuarter(photo, 90) : photo;
  const r: UnwarpResult = await paddle.unwarp(given as never);
  if (r.status !== "unwarped") { rows.push({ id: it.id, landscape, status: r.reason }); continue; }
  const flat = r.canvas as unknown as Canvas;
  const quad = pageQuad(r.mapping, flat);
  rows.push({ id: it.id, landscape, status: "unwarped", bend: r.distortion, coverage: pageCoverage(r.mapping, flat, given), contrast: backgroundContrast(given, quad), ...frameStats(given, quad) });
}
await writeFile(path.join(import.meta.dir, out), JSON.stringify(rows));
console.log(`${rows.length} pages -> ${out}`);
