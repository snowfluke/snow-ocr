// Compares two folders of page Markdown (as bench/run-sdk.ts writes them) page
// by page against the references, with the published SGLang page score.
// Usage: bun bench/compare-md.ts <folder A> <folder B> [rows]
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scorePage } from "./benchmars-score.ts";
import { cacheKey, loadBench } from "./load-cache.ts";

const [a, b, rowsArg = "15"] = process.argv.slice(2);
if (!a || !b) throw new Error("usage: bun bench/compare-md.ts <folder A> <folder B> [rows]");
const { items } = await loadBench();
const md = async (dir: string, id: string) => readFile(path.join(dir, `${cacheKey(id)}.md`), "utf8").catch(() => null);
type Row = { i: number; id: string; source: string; a: number; b: number; sglang: number | null };
const rows: Row[] = [];
for (const [i, it] of items.entries()) {
  const [ta, tb] = await Promise.all([md(a, it.id), md(b, it.id)]);
  if (ta === null || tb === null) continue;
  const sa = scorePage(ta, it.reference, it.reference_extra), sb = scorePage(tb, it.reference, it.reference_extra);
  if (!sa || !sb) continue;
  const sglang = (it as any).outputs?.unlimited_sglang?.metrics?.word_f1 ?? null;
  rows.push({ i, id: it.id, source: (it as any).tags?.source, a: sa.f1, b: sb.f1, sglang });
}
const mean = (f: (r: Row) => number, rs = rows) => rs.reduce((s, r) => s + f(r), 0) / rs.length;
for (const [name, f] of [["A", (r: Row) => r.a], ["B", (r: Row) => r.b], ["SGLang", (r: Row) => r.sglang ?? 0]] as const) {
  console.log(`${name.padEnd(6)} all ${mean(f).toFixed(4)} even ${mean(f, rows.filter((r) => r.i % 2 === 0)).toFixed(4)} odd ${mean(f, rows.filter((r) => r.i % 2 === 1)).toFixed(4)}`);
}
const bySource = new Map<string, Row[]>();
for (const r of rows) bySource.set(r.source, [...(bySource.get(r.source) ?? []), r]);
console.log("\nsource            pages   A       B       SGLang");
for (const [s, rs] of [...bySource].sort((x, y) => mean((r) => r.b - r.a, x[1]) - mean((r) => r.b - r.a, y[1]))) {
  console.log(`${String(s).padEnd(18)}${String(rs.length).padStart(4)}  ${mean((r) => r.a, rs).toFixed(4)}  ${mean((r) => r.b, rs).toFixed(4)}  ${mean((r) => r.sglang ?? 0, rs).toFixed(4)}`);
}
console.log("\nlargest drops A -> B");
for (const r of [...rows].sort((x, y) => x.b - x.a - (y.b - y.a)).slice(0, Number(rowsArg))) {
  console.log(`${(r.b - r.a).toFixed(3)} A ${r.a.toFixed(3)} B ${r.b.toFixed(3)} SGLang ${r.sglang?.toFixed(3)} ${r.id.slice(0, 50)}`);
}
