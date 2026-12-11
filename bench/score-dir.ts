// Scores a folder of Markdown pages (one <cacheKey(id)>.md per page, as
// run-sdk.ts writes) by source, with the even and odd halves, next to
// Benchmars' published per-source F1 of snow-ocr and Unlimited-OCR-2.
// Usage: bun bench/score-dir.ts <folder> [<folder B>]   (BENCH as in load-cache.ts)
// (throwaway measurement script)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { scorePage } from "./benchmars-score.ts";
import { cacheKey, loadBench } from "./load-cache.ts";

const dirs = process.argv.slice(2);
const { items } = await loadBench();
const site = JSON.parse(readFileSync(path.join(import.meta.dir, "data", "benchmars-v2.en.json"), "utf8"));
const bySource = site.breakdowns.find((b: { key: string }) => b.key === "source").values;
type Acc = { n: number; f1: number[]; even: number[]; odd: number[] };
const groups = new Map<string, Acc[]>();
items.forEach((it, i) => {
  const accs = groups.get(it.tags.source) ?? dirs.map(() => ({ n: 0, f1: [], even: [], odd: [] }));
  groups.set(it.tags.source, accs);
  dirs.forEach((dir, d) => {
    const file = path.join(dir, `${cacheKey(it.id)}.md`);
    const s = scorePage(existsSync(file) ? readFileSync(file, "utf8") : "", it.reference, it.reference_extra);
    if (!s) return;
    accs[d]!.n++;
    accs[d]!.f1.push(s.f1);
    (i % 2 === 0 ? accs[d]!.even : accs[d]!.odd).push(s.f1);
  });
});
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
const f = (x: number) => (Number.isNaN(x) ? "  -   " : x.toFixed(4));
const all = dirs.map(() => ({ f1: [] as number[], even: [] as number[], odd: [] as number[] }));
console.log(`${"source".padEnd(34)} ${"n".padStart(4)}  ${dirs.map((_, d) => `run${d} (even/odd)`.padEnd(26)).join("")} site:snow  site:unl`);
for (const [src, accs] of [...groups].sort((a, b) => b[1][0]!.n - a[1][0]!.n)) {
  accs.forEach((a, d) => { all[d]!.f1.push(...a.f1); all[d]!.even.push(...a.even); all[d]!.odd.push(...a.odd); });
  const s = bySource.snow?.[src]?.word_f1, u = bySource.unlimited_sglang?.[src]?.word_f1;
  console.log(`${src.padEnd(34)} ${String(accs[0]!.n).padStart(4)}  ${accs.map((a) => `${f(mean(a.f1))} (${f(mean(a.even))}/${f(mean(a.odd))})`.padEnd(26)).join("")} ${s === undefined ? "  -   " : f(s)}    ${u === undefined ? "  -   " : f(u)}`);
}
console.log(`${"all".padEnd(34)} ${String(all[0]!.f1.length).padStart(4)}  ${all.map((a) => `${f(mean(a.f1))} (${f(mean(a.even))}/${f(mean(a.odd))})`.padEnd(26)).join("")}`);
