// Runs snow-ocr's document path as src does it (Indra's whole-page reading,
// then Paddle assisted by it), one page at a time in one process, and saves
// Paddle's result per page in bench/cache/<name>/ for bench/score-fusion.ts,
// with the CPU and wall time of Indra and Paddle together.
// Usage: THREADS=1 [ARENA=0] bun bench/run-assisted.ts <name> [every-nth-page]
// ARENA=0 turns ONNX Runtime's CPU memory arena and memory patterns off for Paddle.
// SPIN=1 lets ONNX Runtime's idle threads spin (src turns spinning off).
// LAYOUT=<file.onnx> swaps Paddle's layout model (same inputs and first output as PP-DocLayoutV3).
import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import * as ort from "onnxruntime-node";
import { IndraOcrService } from "ppu-indra-ocr";
import { installIndraAssist } from "../src/engines/indra-assist.ts";
import { indraPlacedLines, medianLineHeight, TINY_PRINT_PX } from "../src/engines/indra.ts";
import { openPaddle } from "../src/engines/paddle.ts";
import { FLATTENING } from "../src/read/page-curl.ts";
import { cacheKey, loadBench, pageImage } from "./load-cache.ts";

const name = process.argv[2];
if (!name) throw new Error("usage: bun bench/run-assisted.ts <name> [every-nth-page]");
const every = Number(process.argv[3] ?? 1);
const threads = Number(process.env.THREADS ?? 4);
const arena = process.env.ARENA !== "0";
const spin = process.env.SPIN === "1";
const session = { executionProviders: ["cpu"], intraOpNumThreads: threads, interOpNumThreads: 1, onSessionFallback: () => {}, ...(arena ? {} : { enableCpuMemArena: false, enableMemPattern: false }), extra: { session: { intra_op: { allow_spinning: spin ? "1" : "0" } } } as never };
let peakRss = 0;
const sampler = setInterval(() => (peakRss = Math.max(peakRss, process.memoryUsage().rss)), 100);
const indra = new IndraOcrService({ session });
await indra.initialize();
const paddle = await openPaddle(session, null, FLATTENING);
const assisted = installIndraAssist(paddle, indra);
if (process.env.LAYOUT) {
  const { onSessionFallback: _, ...ortOptions } = session;
  const layout = (paddle as unknown as { document: { pipeline: { stages: { layout: { session: unknown } } } } }).document.pipeline.stages.layout;
  layout.session = await ort.InferenceSession.create(process.env.LAYOUT, ortOptions as never);
}

const { items } = await loadBench();
const outDir = path.join(import.meta.dir, "cache", name);
await mkdir(outDir, { recursive: true });
let n = 0, cpuSum = 0, wallSum = 0;
for (const [i, it] of items.entries()) {
  if (i % every !== 0) continue;
  const file = path.join(outDir, `${cacheKey(it.id)}.json`);
  if (existsSync(file)) continue;
  const img = await loadImage(pageImage(it.input.src));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  const t = performance.now(), cpu = process.cpuUsage();
  const page = await indra.convert(canvas as never);
  // Tiny print goes to Indra at twice the size in src, without Paddle.
  const result = medianLineHeight(page) < TINY_PRINT_PX ? null : await assisted(canvas, { lines: indraPlacedLines(page), boxes: await indra.detect(canvas as never), detLongSide: undefined, upright: false });
  const used = process.cpuUsage(cpu), ms = performance.now() - t, cpuMs = Math.round((used.user + used.system) / 1000);
  await writeFile(file, JSON.stringify({ id: it.id, ms, cpuMs, error: null, result }));
  if (result) { n++; cpuSum += cpuMs; wallSum += ms; }
  process.stderr.write(`${name} ${i} ${Math.round(ms)}ms cpu ${cpuMs}ms\n`);
}
clearInterval(sampler);
console.log(`${name}: ${n} pages, threads ${threads}, arena ${arena}, spin ${spin}, CPU ${(cpuSum / n / 1000).toFixed(2)} s/page, wall ${(wallSum / n / 1000).toFixed(2)} s/page, peak RSS ${Math.round(peakRss / 2 ** 20)} MiB`);
await paddle.destroy();
await indra.destroy();
