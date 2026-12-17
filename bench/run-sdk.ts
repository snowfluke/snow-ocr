// End-to-end benchmark through the public API: every image goes through the
// worker pool, as a caller's would. Scores with the replica, and reports page
// time and the peak memory of all snow-ocr processes together.
// Usage: bun bench/run-sdk.ts [document|quick] [workers]
// EVERY=n reads every nth page only (for pool-size sweeps); GPU=0 forces the CPU; OUT=<folder> sets the output folder; BLOCKS=1 also writes each page's blocks.
import { execFileSync } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SnowOcr } from "../src/index.ts";
import { scorePage } from "./benchmars-score.ts";
import { loadBench, pageImage, imageTag } from "./load-cache.ts";
import { createHash } from "node:crypto";

const cacheKey = (id: string) => createHash("sha1").update(id).digest("hex").slice(0, 20);

const mode = (process.argv[2] ?? "document") as "document" | "quick";
const workers = process.argv[3] ? Number(process.argv[3]) : undefined;
const every = Number(process.env.EVERY ?? 1);
const items = (await loadBench()).items.filter((_, i) => i % every === 0);
// OUT names the output folder under bench/out, so two runs of one page set can be kept side by side.
const outDir = path.join(import.meta.dir, "out", process.env.OUT ?? mode + imageTag);
await mkdir(outDir, { recursive: true });

// Windows has no ps; the working set from CIM stands in for RSS. A PowerShell
// start costs CPU, so Windows samples every 2 s instead of 0.5 s.
const WIN_PROCESSES =
  'Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,WorkingSetSize | % { "$($_.ProcessId) $($_.ParentProcessId) $([int]($_.WorkingSetSize/1024))" }';
const SAMPLE_MS = process.platform === "win32" ? 2000 : 500;

/** pid, parent pid and memory in KiB of every process. */
function processTable(): number[][] {
  const out =
    process.platform === "win32"
      ? execFileSync("powershell", ["-NoProfile", "-Command", WIN_PROCESSES], { encoding: "utf8" })
      : execFileSync("ps", ["-axo", "pid=,ppid=,rss="], { encoding: "utf8" });
  return out.trim().split(/\r?\n/).map((l) => l.trim().split(/\s+/).map(Number));
}

/** Resident memory of this process and its children, in MiB. */
function treeRssMiB(): number {
  const rows = processTable();
  const tree = new Set([process.pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows) if (tree.has(ppid) && !tree.has(pid)) { tree.add(pid); grew = true; }
  }
  return rows.filter(([pid]) => tree.has(pid)).reduce((s, r) => s + r[2], 0) / 1024;
}
let peak = 0;
const sampler = setInterval(() => (peak = Math.max(peak, treeRssMiB())), SAMPLE_MS);

const ocr = SnowOcr.create({ mode, workers, gpu: process.env.GPU !== "0", onNotice: (n) => console.error(`notice: ${JSON.stringify(n)}`) });
console.error(`mode ${mode}, ${ocr.device.maxWorkers} worker(s) x ${ocr.device.threadsPerWorker} thread(s)`);
const t0 = performance.now();
const rows = await Promise.all(
  items.map(async (it) => {
    const pages = await ocr.recognizeDocument(pageImage(it.input.src));
    const page = pages[0];
    await writeFile(path.join(outDir, `${cacheKey(it.id)}.md`), page.markdown);
    // BLOCKS=1 keeps each page's blocks, for bench/attribute-odb.ts.
    if (process.env.BLOCKS) await writeFile(path.join(outDir, `${cacheKey(it.id)}.blocks.json`), JSON.stringify({ id: it.id, source: page.source, rotation: page.rotation, width: page.width, height: page.height, timings: page.timings, blocks: page.blocks }));
    process.stderr.write(".");
    return { it, page, score: scorePage(page.markdown, it.reference, it.reference_extra) };
  }),
);
const wallS = (performance.now() - t0) / 1000;
await ocr.close();
clearInterval(sampler);

const scored = rows.filter((r) => r.score);
const mean = (f: (r: (typeof scored)[number]) => number) => scored.reduce((s, r) => s + f(r), 0) / scored.length;
const ms = rows.map((r) => r.page.timings.total).sort((a, b) => a - b);
const sources = rows.reduce<Record<string, number>>((m, r) => ((m[r.page.source] = (m[r.page.source] ?? 0) + 1), m), {});
const summary = {
  mode,
  gpu: ocr.device.gpu?.provider ?? "cpu",
  workers: ocr.device.maxWorkers,
  threadsPerWorker: ocr.device.threadsPerWorker,
  pages: rows.length,
  scored: scored.length,
  f1: mean((r) => r.score!.f1),
  recall: mean((r) => r.score!.recall),
  precision: mean((r) => r.score!.precision),
  pageMsP50: ms[ms.length >> 1],
  pageMsMax: ms.at(-1),
  slowestOverMedian: ms.at(-1)! / ms[ms.length >> 1],
  wallS,
  pagesPerMin: (rows.length / wallS) * 60,
  peakRssMiB: Math.round(peak),
  sources,
};
await writeFile(path.join(import.meta.dir, "out", `summary-${mode}.json`), JSON.stringify(summary, null, 2));
// Each page's route, rotation and timings, for per-page comparisons between runs.
await writeFile(path.join(outDir, "pages.json"), JSON.stringify(Object.fromEntries(rows.map((r) => [r.it.id, { source: r.page.source, rotation: r.page.rotation, timings: r.page.timings, f1: r.score?.f1 ?? null }]))));
console.log(JSON.stringify(summary, null, 2));
