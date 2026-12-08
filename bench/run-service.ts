// Page latency as Benchmars measures it: one process, the models loaded, one
// warm-up page that is not recorded, then every page one at a time. Benchmars
// marks a page failed (score 0) when it takes more than 10 times the engine's
// median, so this reports the slowest pages against that limit.
// Usage: bun bench/run-service.ts [document|quick]
// THREADS=n sets ONNX threads (default: the service's own), IMG=data/img-orig
// reads the OmniDocBench originals, GPU=0 forces the CPU.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SnowOcrService } from "../src/index.ts";
import { scorePage } from "./benchmars-score.ts";
import { cacheKey, imageTag, loadBench, pageImage } from "./load-cache.ts";

/** Benchmars' failure rule: slower than this many times the median. */
const FAIL_OVER_MEDIAN = 10;

const mode = (process.argv[2] ?? "document") as "document" | "quick";
const { items } = await loadBench();
const outDir = path.join(import.meta.dir, "out", `service-${mode}${imageTag}`);
await mkdir(outDir, { recursive: true });

const service = new SnowOcrService({ mode, gpu: process.env.GPU !== "0", threads: process.env.THREADS ? Number(process.env.THREADS) : undefined });
await service.initialize();
console.error(`mode ${mode}, ${service.device.threadsPerWorker} thread(s) default, THREADS=${process.env.THREADS ?? "-"}, gpu ${service.device.gpu?.name ?? "none"}`);
await service.recognizeDocument(pageImage(items[0]!.input.src)); // warm-up, as Benchmars does

const rows: { id: string; index: number; ms: number; f1: number | null; source: string }[] = [];
for (const [index, it] of items.entries()) {
  const t = performance.now();
  const [page] = await service.recognizeDocument(pageImage(it.input.src));
  const ms = performance.now() - t;
  await writeFile(path.join(outDir, `${cacheKey(it.id)}.md`), page!.markdown);
  rows.push({ id: it.id, index, ms, f1: scorePage(page!.markdown, it.reference, it.reference_extra)?.f1 ?? null, source: page!.source });
  process.stderr.write(".");
}
await service.destroy();

const scored = rows.filter((r) => r.f1 !== null);
const meanF1 = (rs: typeof scored) => rs.reduce((s, r) => s + r.f1!, 0) / rs.length;
const sorted = rows.map((r) => r.ms).sort((a, b) => a - b);
const p50 = sorted[sorted.length >> 1]!;
const slowest = [...rows].sort((a, b) => b.ms - a.ms).slice(0, 5);
const summary = {
  mode,
  images: process.env.IMG ?? "data/img",
  threads: process.env.THREADS ?? "default",
  f1: meanF1(scored),
  // Halves by position in the page list, as run-distorted.ts and score-fusion.ts split them.
  f1Even: meanF1(scored.filter((r) => r.index % 2 === 0)),
  f1Odd: meanF1(scored.filter((r) => r.index % 2 === 1)),
  pageMsP50: Math.round(p50),
  slowestOverMedian: Number((sorted.at(-1)! / p50).toFixed(2)),
  overFailLimit: rows.filter((r) => r.ms > FAIL_OVER_MEDIAN * p50).map((r) => r.id),
  slowest: slowest.map((r) => `${r.id.slice(0, 40)} ${Math.round(r.ms)} ms ${r.source}`),
};
await writeFile(path.join(outDir, "_summary.json"), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
