// Scores text-line reads (`recognize()`, src/read/line-reader.ts) through the
// worker pool: each page's lines joined one per row, word F1 against the
// set's reference. Word F1 counts words, not their order, so it measures how
// well the lines are read, not the layout a document read adds.
// Usage: bun bench/run-lines.ts [rot5|rot15|rot90|persp|photo]
// BENCH and IMG pick the set as for run-sdk.ts; a distortion kind reads the
// distorted copies of the Benchmars pages instead. GPU=0 keeps to the CPU.
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { SnowOcr } from "../src/index.ts";
import { scorePage } from "./benchmars-score.ts";
import { distortedPath, KINDS } from "./distort.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const kind = process.argv[2] as (typeof KINDS)[number] | undefined;
if (kind !== undefined && !KINDS.includes(kind)) throw new Error(`usage: bun bench/run-lines.ts [${KINDS.join("|")}]`);
const items = (await loadBench()).items;
const ocr = SnowOcr.create({ mode: "quick", gpu: process.env.GPU !== "0" });
const t0 = performance.now();
const rows = await Promise.all(
  items.map(async (it) => {
    const [page] = await ocr.recognize(kind ? distortedPath(kind, it.input.src) : pageImage(it.input.src));
    process.stderr.write(".");
    return { id: it.id, score: scorePage(page!.text, it.reference, it.reference_extra), confidence: page!.confidence, timings: page!.timings };
  }),
);
const wallS = (performance.now() - t0) / 1000;
await ocr.close();
const scored = rows.filter((r) => r.score);
const mean = (f: (r: (typeof scored)[number]) => number) => scored.reduce((s, r) => s + f(r), 0) / scored.length;
// Per page, for comparing two runs page by page (OUT names the file).
const outDir = path.join(import.meta.dir, "out", "lines");
await mkdir(outDir, { recursive: true });
await writeFile(path.join(outDir, `${process.env.OUT ?? kind ?? "set"}.json`), JSON.stringify(rows.map((r) => ({ id: r.id, f1: r.score?.f1 ?? null, confidence: r.confidence, timings: r.timings }))));
console.log(JSON.stringify({ set: kind ?? process.env.BENCH ?? "benchmars", pages: rows.length, scored: scored.length, f1: mean((r) => r.score!.f1), meanConfidence: mean((r) => r.confidence), pagesPerMin: (rows.length / wallS) * 60 }, null, 2));
