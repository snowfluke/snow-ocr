// Pages where an output folder trails SGLang most, with the reference words it
// missed and the words it added (bag of words, as the scorer counts them).
// Usage: bun bench/gap-words.ts <folder> [pages]
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scorePage, words } from "./benchmars-score.ts";
import { cacheKey, loadBench } from "./load-cache.ts";

const [dir, n = "15"] = process.argv.slice(2);
if (!dir) throw new Error("usage: bun bench/gap-words.ts <folder> [pages]");
const { items } = await loadBench();
const count = (ws: string[]) => ws.reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map<string, number>());
const minus = (a: Map<string, number>, b: Map<string, number>) => [...a].flatMap(([w, k]) => Array(Math.max(0, k - (b.get(w) ?? 0))).fill(w) as string[]);
const rows = [];
for (const it of items) {
  const out = await readFile(path.join(dir, `${cacheKey(it.id)}.md`), "utf8").catch(() => null);
  const s = out === null ? null : scorePage(out, it.reference, it.reference_extra);
  const sg = (it as { outputs?: Record<string, { metrics?: { word_f1?: number } }> }).outputs?.unlimited_sglang?.metrics?.word_f1;
  if (!s || out === null || sg === undefined) continue;
  const ref = count(words(it.reference)), extra = count(words(`${it.reference}\n${it.reference_extra}`)), got = count(words(out));
  rows.push({ id: it.id, f1: s.f1, sg, missed: minus(ref, got), added: minus(got, extra) });
}
for (const r of rows.sort((a, b) => a.f1 - a.sg - (b.f1 - b.sg)).slice(0, Number(n))) {
  console.log(`${(r.f1 - r.sg).toFixed(3)} ours ${r.f1.toFixed(3)} SGLang ${r.sg.toFixed(3)} ${r.id.slice(0, 60)}`);
  console.log(`   missed ${r.missed.length}: ${r.missed.slice(0, 18).join(" ")}`);
  console.log(`   added  ${r.added.length}: ${r.added.slice(0, 18).join(" ")}`);
}
