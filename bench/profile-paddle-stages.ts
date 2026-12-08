// Cost of each stage of Paddle's document pipeline, by difference: the same
// pages read with one stage switched off at a time. One service per
// configuration, so no result cache is shared between configurations.
// Reports process CPU time, because wall time on a shared machine moved by
// more than the stages themselves (a run under load gave negative stages).
// Usage: bun bench/profile-paddle-stages.ts [config ...]   (default: all)
// "shipped" is snow-ocr's configuration: no line orientation, Indra's detector.
// "shippedV4" is the same with PP-DocLayoutV4 (bench/data/models) as the layout model.
// (throwaway measurement script: no tests, typed loosely)
import path from "node:path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";
import { installIndraAssist } from "../src/engines/indra-assist.ts";
import { deviceProfile } from "../src/device/profile.ts";
import { sessionSettings } from "../src/engines/session.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const { items } = await loadBench();
const sample = items.filter((_, i) => i % 7 === 0);
const pages: Canvas[] = [];
for (const it of sample) {
  const img = await loadImage(pageImage(it.input.src));
  const c = createCanvas(img.width, img.height);
  c.getContext("2d").drawImage(img, 0, 0);
  pages.push(c);
}
// One worker's share of the threads, as the SDK runs it (THREADS overrides):
// all 8 threads in one process cost more than twice the CPU on an M1
// (4 performance + 4 efficiency cores), so that measured no real setup.
const device = deviceProfile("document", { gpu: false });
const session = { ...sessionSettings(device), intraOpNumThreads: Number(process.env.THREADS ?? device.threadsPerWorker) };
process.stderr.write(`threads ${session.intraOpNumThreads}\n`);
const OFF = { tables: false, formulas: false, orientation: false, textlineOrientation: false } as const;
const configs: Record<string, (s: PaddleOcrService, c: Canvas) => Promise<unknown>> = {
  full: (s, c) => s.recognizeDocument(c as never),
  noTables: (s, c) => s.recognizeDocument(c as never, { tables: false }),
  noFormulas: (s, c) => s.recognizeDocument(c as never, { formulas: false }),
  noOrientation: (s, c) => s.recognizeDocument(c as never, { orientation: false, textlineOrientation: false }),
  layoutDetRec: (s, c) => s.recognizeDocument(c as never, OFF),
  detRec: (s, c) => s.recognize(c as never, { noCache: true }),
  shipped: (s, c) => s.recognizeDocument(c as never, { textlineOrientation: false }),
  shippedV4: (s, c) => s.recognizeDocument(c as never, { textlineOrientation: false }),
  // The shipped pipeline with one stage off at a time, and Indra on its own.
  shippedNoFormulas: (s, c) => s.recognizeDocument(c as never, { textlineOrientation: false, formulas: false }),
  shippedNoTables: (s, c) => s.recognizeDocument(c as never, { textlineOrientation: false, tables: false }),
  shippedNoOrientation: (s, c) => s.recognizeDocument(c as never, { textlineOrientation: false, orientation: false }),
  shippedBare: (s, c) => s.recognizeDocument(c as never, OFF),
  indraOnly: () => Promise.resolve(),
};
const LAYOUT_V4 = path.join(import.meta.dir, "data/models/PP-DocLayoutV4.onnx");
const chosen = process.argv.slice(2);
const out: Record<string, number> = {};
for (const name of Object.keys(configs)) {
  if (chosen.length && !chosen.includes(name)) continue;
  const model = name === "shippedV4" ? { ...MODEL_PRESETS["v6-small"], layout: LAYOUT_V4 } : MODEL_PRESETS["v6-small"];
  const s = new PaddleOcrService({ model, document: { enabled: true }, session });
  await s.initialize();
  const indra = name.startsWith("shipped") || name === "indraOnly" ? new IndraOcrService({ session }) : null;
  if (indra) {
    await indra.initialize();
    installIndraAssist(s, indra);
  }
  if (name === "indraOnly") configs.indraOnly = (_s, c) => indra!.convert(c as never);
  await configs[name](s, pages[0]); // warm-up, not timed
  let total = 0, wall = 0;
  for (const c of pages.slice(1)) {
    const t = process.cpuUsage(), w = performance.now();
    await configs[name](s, c);
    wall += performance.now() - w;
    const d = process.cpuUsage(t);
    total += (d.user + d.system) / 1000;
  }
  await s.destroy();
  await indra?.destroy();
  out[name] = Math.round(total / (pages.length - 1));
  process.stderr.write(`${name} ${out[name]} CPU ms/page, ${Math.round(wall / (pages.length - 1))} wall ms/page\n`);
}
if (chosen.length) {
  console.log(JSON.stringify({ cpuMsPerPage: out }, null, 1));
  process.exit(0);
}
console.log(JSON.stringify({
  cpuMsPerPage: out,
  stageMs: {
    tables: out.full - out.noTables,
    formulas: out.full - out.noFormulas,
    orientation: out.full - out.noOrientation,
    layoutAndAssembly: out.layoutDetRec - out.detRec,
    detectionAndRecognition: out.detRec,
  },
}, null, 1));
