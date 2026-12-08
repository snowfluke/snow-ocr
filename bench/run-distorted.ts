// Scores snow-ocr's document path on a distorted copy of the Benchmars pages
// (bench/distort.ts), through src's own readPage, with one stage choice
// changed at a time. Per-page F1 goes to bench/out/distorted/<kind>-<variant>.json.
//
// Usage: bun bench/run-distorted.ts <kind> <variant>
//   kind:    rot5 | rot15 | rot90 | persp | photo | flat (the original pages)
//   variant: base | v4 | unwarp | textline | v4-unwarp | quick
// (throwaway measurement script)
import { mkdir } from "node:fs/promises";
import path from "node:path";
import * as ort from "onnxruntime-node";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";
import { installFormulaDecoder } from "../src/engines/formula-decoder.ts";
import { installIndraAssist } from "../src/engines/indra-assist.ts";
import { readPage, type Engines } from "../src/read/page-reader.ts";
import { scorePage } from "./benchmars-score.ts";
import { distortedPath, KINDS } from "./distort.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const [kind, variant] = process.argv.slice(2);
if (![...KINDS, "flat"].includes(kind as never) || !["base", "v4", "unwarp", "textline", "v4-unwarp", "quick"].includes(variant)) {
  throw new Error("usage: bun bench/run-distorted.ts <rot5|rot15|rot90|persp|photo|flat> <base|v4|unwarp|textline|v4-unwarp|quick>");
}
const threads = Number(process.env.THREADS ?? 4);
const session = { executionProviders: ["cpu"], intraOpNumThreads: threads, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" as const } } }, onSessionFallback: () => {} };
const indra = new IndraOcrService({ session });
await indra.initialize();

let engines: Engines;
if (variant === "quick") engines = { mode: "quick", indra };
else {
  const v4 = variant.startsWith("v4");
  // LAYOUT=<path> swaps in another layout model file (for the int8 tests).
  const layout = v4 ? path.join(import.meta.dir, "data/models/PP-DocLayoutV4.onnx") : process.env.LAYOUT;
  const model = layout ? { ...MODEL_PRESETS["v6-small"], layout } : MODEL_PRESETS["v6-small"];
  const paddle = new PaddleOcrService({
    model,
    document: { enabled: true, textlineOrientation: variant === "textline", deskew: false },
    // src loads unwarping and lets the page reader turn it on per page;
    // the "unwarp" variants no longer flatten every page.
    unwarping: { enabled: true },
    session,
  });
  await paddle.initialize();
  const { onSessionFallback: _, ...ortOptions } = session;
  await installFormulaDecoder((paddle as unknown as { document: { pipeline: { stages: { formulas: unknown } } } }).document.pipeline.stages.formulas, ortOptions, (file) => ort.InferenceSession.create(file, ortOptions));
  engines = { mode: "document", indra, paddle, assisted: installIndraAssist(paddle, indra) };
}

const { items } = await loadBench();
const perPage: Record<string, number> = {};
const sum = { all: 0, even: 0, odd: 0 }, n = { all: 0, even: 0, odd: 0 };
const t0 = performance.now();
for (const [i, it] of items.entries()) {
  const file = kind === "flat" ? pageImage(it.input.src) : distortedPath(kind as never, it.input.src);
  const img = await loadImage(file);
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  const page = await readPage(engines, canvas);
  const s = scorePage(page.markdown, it.reference, it.reference_extra);
  if (!s) continue;
  perPage[it.id] = s.f1;
  for (const k of ["all", i % 2 ? "odd" : "even"] as const) { sum[k] += s.f1; n[k]++; }
}
const outDir = path.join(import.meta.dir, "out/distorted");
await mkdir(outDir, { recursive: true });
const tag = process.env.LAYOUT ? `-${path.basename(process.env.LAYOUT, ".onnx")}` : "";
await Bun.write(path.join(outDir, `${kind}-${variant}${tag}.json`), JSON.stringify(perPage));
console.log(`${kind.padEnd(6)} ${(variant + tag).padEnd(10)} F1 ${(sum.all / n.all).toFixed(4)} even ${(sum.even / n.even).toFixed(4)} odd ${(sum.odd / n.odd).toFixed(4)}  ${((performance.now() - t0) / 1000 / items.length).toFixed(1)} s/page`);
await indra.destroy();
if (engines.mode === "document") await engines.paddle.destroy();
