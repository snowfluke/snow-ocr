// CPU and wall time of each stage inside one snow-ocr document page, by
// wrapping the engines' stage methods. Stages that overlap in time share CPU,
// so overlapping stages are marked by "overlap" > 0.
// Usage: bun bench/profile-stage-cpu.ts   (THREADS overrides 4)
// (throwaway measurement script: patches package internals of ppu-paddle-ocr 6.9.0)
import path from "node:path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { indraPlacedLines } from "../src/engines/indra.ts";
import { openPaddle } from "../src/engines/paddle.ts";
import { FLATTENING } from "../src/read/page-curl.ts";
import { LayoutService } from "../node_modules/ppu-paddle-ocr/core/layout/layout.service.js";
import { BaseRecognitionService } from "../node_modules/ppu-paddle-ocr/core/base-recognition.service.js";
import { BaseDetectionService } from "../node_modules/ppu-paddle-ocr/core/base-detection.service.js";
import { FormulaService } from "../node_modules/ppu-paddle-ocr/core/formula/formula.service.js";
import { TableService } from "../node_modules/ppu-paddle-ocr/core/table/table.service.js";
import { PageOrientationService } from "../node_modules/ppu-paddle-ocr/core/orientation/orientation.service.js";
import { installIndraAssist } from "../src/engines/indra-assist.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const stats: Record<string, { cpu: number; wall: number; calls: number }> = {};
let active = 0, overlapMs = 0;
function wrap(name: string, protoIn: object, method: string) {
  const proto = protoIn as Record<string, unknown>;
  const orig = proto[method] as (...a: unknown[]) => Promise<unknown>;
  proto[method] = async function (this: unknown, ...args: unknown[]) {
    const c = process.cpuUsage(), w = performance.now();
    if (active++ > 0) overlapMs++;
    try { return await orig.apply(this, args); } finally {
      active--;
      const d = process.cpuUsage(c), s = (stats[name] ??= { cpu: 0, wall: 0, calls: 0 });
      s.cpu += (d.user + d.system) / 1000; s.wall += performance.now() - w; s.calls++;
    }
  };
}
wrap("paddle layout", LayoutService.prototype, "run");
wrap("paddle recognition", BaseRecognitionService.prototype, "run");
wrap("paddle detection", BaseDetectionService.prototype, "run");
wrap("paddle formulas", FormulaService.prototype, "run");
wrap("paddle tables", TableService.prototype, "run");
wrap("paddle page orientation", PageOrientationService.prototype, "classify");
wrap("indra detect (for paddle)", IndraOcrService.prototype as never, "detect");
wrap("indra convert (whole page)", IndraOcrService.prototype as never, "convert");

const { items } = await loadBench();
const pages: Canvas[] = [];
for (const it of items.filter((_, i) => i % 7 === 0)) {
  const img = await loadImage(pageImage(it.input.src));
  const c = createCanvas(img.width, img.height); c.getContext("2d").drawImage(img, 0, 0); pages.push(c);
}
const threads = Number(process.env.THREADS ?? 4);
// The pipeline as src runs it: Indra first, then Paddle assisted by Indra's lines, int8 formulas, no spinning.
const session = { executionProviders: ["cpu"], intraOpNumThreads: threads, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" as const } } }, onSessionFallback: () => {} };
const indra = new IndraOcrService({ session });
await indra.initialize();
const paddle = await openPaddle(session, null, FLATTENING);
const assisted = installIndraAssist(paddle, indra);
const read = async (c: Canvas) => assisted(c, { lines: indraPlacedLines(await indra.convert(c as never)), boxes: await indra.detect(c as never), detLongSide: undefined, upright: false });
await read(pages[0]); // warm-up
for (const k of Object.keys(stats)) delete stats[k];
overlapMs = 0;
const c0 = process.cpuUsage(), w0 = performance.now();
for (const p of pages.slice(1)) await read(p);
const d0 = process.cpuUsage(c0), n = pages.length - 1;
const totalCpu = (d0.user + d0.system) / 1000 / n, totalWall = (performance.now() - w0) / n;
console.log(`threads ${threads}, ${n} pages; per page: CPU ${(totalCpu / 1000).toFixed(2)} s, wall ${(totalWall / 1000).toFixed(2)} s; overlapping stage calls ${overlapMs}`);
for (const [k, v] of Object.entries(stats).sort((a, b) => b[1].cpu - a[1].cpu))
  console.log(`${k.padEnd(28)} CPU ${(v.cpu / n / 1000).toFixed(2).padStart(6)} s  wall ${(v.wall / n / 1000).toFixed(2).padStart(5)} s  calls/page ${(v.calls / n).toFixed(1)}`);
await paddle.destroy(); await indra.destroy();
