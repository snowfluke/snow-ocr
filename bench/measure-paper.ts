// Experiment: what the page image's paper looks like. A PDF render's paper is exactly white;
// a scan's or a photo's paper has sensor noise, so few pixels are exactly 255. Per page, on a
// copy ROWS pixels tall: the share of pixels at luma 255 (`pureWhite`), the paper's luma
// (90th percentile), the 10th percentile, and the mean saturation.
// Usage: BENCH=<set> IMG=<dir> PAPER_OUT=<file> bun bench/measure-paper.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { loadBench, pageImage } from "./load-cache.ts";

const ROWS = 256;
const out = process.env.PAPER_OUT;
if (!out) throw new Error("set PAPER_OUT");
const quantile = (v: number[], p: number) => v.sort((a, b) => a - b)[Math.min(v.length - 1, Math.floor(p * (v.length - 1)))];

const { items } = await loadBench();
const rows = [];
for (const it of items) {
  const img = await loadImage(await readFile(pageImage(it.input.src)));
  const w = Math.max(1, Math.round((img.width * ROWS) / img.height));
  const c = createCanvas(w, ROWS);
  // No smoothing: an averaged pixel would turn a white neighbour of ink grey.
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(img, 0, 0, w, ROWS);
  const px = g.getImageData(0, 0, w, ROWS).data;
  const luma: number[] = [];
  let white = 0, sat = 0;
  for (let i = 0; i < px.length; i += 4) {
    const r = px[i], gr = px[i + 1], b = px[i + 2];
    const l = 0.299 * r + 0.587 * gr + 0.114 * b;
    luma.push(l);
    if (r === 255 && gr === 255 && b === 255) white++;
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
    sat += mx ? (mx - mn) / mx : 0;
  }
  const n = px.length / 4;
  rows.push({ id: it.id, pureWhite: white / n, paperLuma: quantile(luma, 0.9), darkLuma: quantile(luma, 0.1), saturation: sat / n });
}
await writeFile(path.join(import.meta.dir, out), JSON.stringify(rows));
console.log(`${rows.length} pages -> ${out}`);
