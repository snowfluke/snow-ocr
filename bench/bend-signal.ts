// ArbDR's bend per image, as ppu-paddle-ocr's unwarp() measures it (the
// measure of src/read/page-curl.ts), for choosing and checking the flatten
// limit on flat and photographed page sets. Appends
// "set<TAB>file<TAB>degrees<TAB>width<TAB>height" to bench/out/bend-signal.tsv.
// Usage: bun bench/bend-signal.ts <set name> <image folder>
import { appendFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { PaddleOcrService } from "ppu-paddle-ocr";

const [set, dir] = process.argv.slice(2);
if (!set || !dir) throw new Error("usage: bun bench/bend-signal.ts <set name> <image folder>");
// A limit no page reaches: every page is measured, none is flattened.
const paddle = new PaddleOcrService({ unwarping: { enabled: true, method: "arbdr", flatLimitDegrees: Number.POSITIVE_INFINITY }, session: { executionProviders: ["cpu"], intraOpNumThreads: 4 } });
await paddle.initialize();
const out = path.join(import.meta.dir, "out", "bend-signal.tsv");
const files = readdirSync(dir).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
const t0 = performance.now();
for (const f of files) {
  const img = await loadImage(path.join(dir, f));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  const r = await paddle.unwarp(canvas as never);
  appendFileSync(out, `${set}\t${f}\t${r.distortion?.toFixed(3) ?? "none"}\t${img.width}\t${img.height}\n`);
}
await paddle.destroy();
console.log(`${set}: ${files.length} images, ${((performance.now() - t0) / files.length).toFixed(0)} ms each`);
