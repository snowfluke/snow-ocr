// Checks rebuilt references against Benchmars' v2 sample pages: each engine's
// published output, scored with the replica scorer and our reference, should
// give the published per-page F1.
// Usage: bun bench/check-v2-refs.ts <set file in bench/data> <id prefix>
// (throwaway measurement script)
import { readFileSync } from "node:fs";
import path from "node:path";
import { scorePage, type BenchItem } from "./benchmars-score.ts";

const [setFile, prefix] = process.argv.slice(2);
const read = (f: string) => JSON.parse(readFileSync(path.join(import.meta.dir, "data", f), "utf8")).samples.items as BenchItem[];
const ours = new Map(read(setFile!).map((it) => [it.id, it]));
const diffs: number[] = [];
let missing = 0;
for (const s of read("benchmars-v2.en.json").filter((it) => it.id.startsWith(prefix!))) {
  const it = ours.get(s.id);
  if (!it) { missing++; continue; }
  for (const [engine, out] of Object.entries(s.outputs)) {
    const published = out.metrics?.word_f1;
    if (published == null) continue;
    const mine = scorePage(out.text, it.reference, it.reference_extra)?.f1 ?? 0;
    diffs.push(Math.abs(mine - published));
    if (Math.abs(mine - published) > 0.005) console.log(`${s.id} ${engine}: ours ${mine.toFixed(4)}, published ${published.toFixed(4)}`);
  }
}
diffs.sort((a, b) => a - b);
console.log(`${diffs.length} (engine, page) scores, ${missing} sample pages not in our set; mean |diff| ${(diffs.reduce((a, b) => a + b, 0) / diffs.length).toFixed(5)}, max ${diffs.at(-1)?.toFixed(4)}`);
