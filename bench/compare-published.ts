// Compares cached local engine results with the published outputs for the same
// engine, page by page, to confirm the local run reproduces the benchmark run.
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { scorePage, type BenchItem } from "./benchmars-score.ts";

const [engine, field = "markdown"] = process.argv.slice(2);
const bench = JSON.parse(await readFile(path.join(import.meta.dir, "data/benchmars-ocr.en.json"), "utf8"));
const byId = new Map<string, BenchItem>(bench.samples.items.map((it: BenchItem) => [it.id, it]));
const dir = path.join(import.meta.dir, "cache", engine);
let n = 0, same = 0, sumLocal = 0, sumPub = 0;
for (const f of await readdir(dir)) {
  if (f.startsWith("_")) continue;
  const c = JSON.parse(await readFile(path.join(dir, f), "utf8"));
  const it = byId.get(c.id)!;
  const local: string = c.result?.[field] ?? "";
  const pub = it.outputs[engine]?.text ?? "";
  const sl = scorePage(local, it.reference, it.reference_extra);
  const sp = scorePage(pub, it.reference, it.reference_extra);
  if (!sl || !sp) continue;
  n++; sumLocal += sl.f1; sumPub += sp.f1;
  if (local.trim() === pub.trim()) same++;
}
console.log(`${engine}.${field}: pages ${n}, identical text ${same}, mean F1 local ${(sumLocal / n).toFixed(4)} published ${(sumPub / n).toFixed(4)}`);
