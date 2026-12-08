// Splits the formula reader's cost into encoder and decoder runs, and counts
// decoder steps, on the profiler's sample pages (shipped pipeline, 4 threads).
// Usage: ANY_MODEL=<path to any .onnx> bun bench/profile-formula.ts
// (throwaway measurement script)
import path from "node:path";
import * as ort from "onnxruntime-node";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";
import { installIndraAssist } from "../src/engines/indra-assist.ts";
import { loadBench, pageImage } from "./load-cache.ts";

let recBatch = 0, recWidth = 0;
const stats: Record<string, { cpu: number; wall: number; calls: number; tokens: number }> = {};
// Sessions share one prototype; a throwaway session from any model reaches it.
const probe = await ort.InferenceSession.create(process.env.ANY_MODEL!);
const proto = Object.getPrototypeOf(probe) as { run: (...a: unknown[]) => Promise<unknown> };
const orig = proto.run;
proto.run = async function (this: { inputNames: readonly string[] }, ...args: unknown[]) {
  const feeds = args[0] as Record<string, { dims: number[] }>;
  const first = feeds[this.inputNames[0]]?.dims ?? [];
  const isRec = first.length === 4 && first[2] === 48;
  const key = this.inputNames.includes("input_ids") ? "formula decoder" : this.inputNames.includes("pixel_values") ? "formula encoder" : isRec ? "line recognizer" : "other models";
  if (isRec) { recBatch += first[0]; recWidth += first[3]; }
  const c = process.cpuUsage(), w = performance.now();
  try { return await orig.apply(this, args); } finally {
    const d = process.cpuUsage(c), s = (stats[key] ??= { cpu: 0, wall: 0, calls: 0, tokens: 0 });
    s.cpu += (d.user + d.system) / 1000; s.wall += performance.now() - w; s.calls++;
    if (key === "formula decoder") s.tokens += ((args[0] as { input_ids: { dims: number[] } }).input_ids.dims[1]);
  }
};
const { items } = await loadBench();
const pages: Canvas[] = [];
for (const it of items.filter((_, i) => i % 7 === 0)) {
  const img = await loadImage(pageImage(it.input.src));
  const c = createCanvas(img.width, img.height); c.getContext("2d").drawImage(img, 0, 0); pages.push(c);
}
const session = { executionProviders: ["cpu"], intraOpNumThreads: 4, interOpNumThreads: 1 };
const paddle = new PaddleOcrService({ model: MODEL_PRESETS["v6-small"], document: { enabled: true, textlineOrientation: false }, session });
const indra = new IndraOcrService({ session });
await paddle.initialize(); await indra.initialize(); installIndraAssist(paddle, indra);
await paddle.recognizeDocument(pages[0] as never);
for (const k of Object.keys(stats)) delete stats[k];
for (const p of pages.slice(1)) await paddle.recognizeDocument(p as never);
const n = pages.length - 1, enc = stats["formula encoder"], dec = stats["formula decoder"];
for (const [k, v] of Object.entries(stats)) console.log(`${k.padEnd(16)} CPU ${(v.cpu / n / 1000).toFixed(2)} s/page, wall ${(v.wall / n / 1000).toFixed(2)} s/page, runs ${(v.calls / n).toFixed(1)}/page`);
console.log(`formulas ${(enc.calls / n).toFixed(1)}/page; decoder steps per formula ${(dec.calls / enc.calls).toFixed(1)}; mean sequence length per step ${(dec.tokens / dec.calls).toFixed(1)}; CPU ms per decoder step ${(dec.cpu / dec.calls).toFixed(1)}; CPU ms per encoder run ${(enc.cpu / enc.calls).toFixed(0)}`);
const rec = stats["line recognizer"];
if (rec) console.log(`line recognizer: ${(rec.calls / n).toFixed(1)} runs/page, mean batch ${(recBatch / rec.calls).toFixed(2)} crops, mean width ${(recWidth / rec.calls).toFixed(0)} px, CPU ${(rec.cpu / rec.calls).toFixed(1)} ms/run, lines/page ${(recBatch / n).toFixed(1)}`);
await paddle.destroy(); await indra.destroy();
