// Self-check: the replica scorer must reproduce the published aggregates.
// Fails if any engine drifts by more than 0.001.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scorePage, type BenchItem } from "./benchmars-score.ts";

const bench = JSON.parse(await readFile(path.join(import.meta.dir, "data/benchmars-ocr.en.json"), "utf8"));
const items: BenchItem[] = bench.samples.items;
let ok = true;
for (const m of bench.models as { id: string; values: { word_f1: number } }[]) {
  const fs: number[] = [];
  for (const it of items) {
    const out = it.outputs[m.id];
    const s = scorePage(out.text, it.reference, it.reference_extra ?? "");
    if (!s) continue;
    const failed = !out.metrics || out.metrics.word_f1 === null;
    fs.push(failed ? 0 : s.f1);
  }
  const replica = fs.reduce((a, b) => a + b, 0) / fs.length;
  const diff = replica - m.values.word_f1;
  const limit = 0.001;
  if (Math.abs(diff) > limit) ok = false;
  console.log(`${m.id.padEnd(18)} replica ${replica.toFixed(4)} published ${m.values.word_f1.toFixed(4)} diff ${diff >= 0 ? "+" : ""}${diff.toFixed(4)}`);
}
if (!ok) throw new Error("replica scorer drifted from the published numbers");
console.log("scorer check passed");
