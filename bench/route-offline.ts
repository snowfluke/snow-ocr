// Scores page-route rules offline: for each page, Indra's reading (quick mode)
// or the full pipeline's (routing off), chosen from Indra's line confidences
// as src/read/page-route.ts would, with both halves of the pages.
// Usage: bun bench/route-offline.ts <quick folder> <full folder> <indra cache>
import { readFile } from "node:fs/promises";
import path from "node:path";
import { scorePage } from "./benchmars-score.ts";
import { cacheKey, loadBench, loadCache } from "./load-cache.ts";

const [quickDir, fullDir, indraCache] = process.argv.slice(2);
if (!quickDir || !fullDir || !indraCache) throw new Error("usage: bun bench/route-offline.ts <quick folder> <full folder> <indra cache>");
const { items } = await loadBench();
const indra = await loadCache(indraCache);
const md = (dir: string, id: string) => readFile(path.join(dir, `${cacheKey(id)}.md`), "utf8");

type Row = { i: number; quick: number; full: number; lines: { text: string; conf: number }[] };
const rows: Row[] = [];
for (const [i, it] of items.entries()) {
  const q = scorePage(await md(quickDir, it.id), it.reference, it.reference_extra);
  const f = scorePage(await md(fullDir, it.id), it.reference, it.reference_extra);
  if (!q || !f) continue;
  rows.push({ i, quick: q.f1, full: f.f1, lines: indra.get(it.id)!.result.lines });
}

const routed = (r: Row, conf: number, share: number) => {
  if (r.lines.length === 0 || r.lines.some((l) => l.text.includes("$"))) return false;
  return r.lines.filter((l) => l.conf < conf).length / r.lines.length < share;
};
const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length;
const report = (label: string, pick: (r: Row) => number, n: number) => {
  const half = (h: number) => mean(rows.filter((r) => r.i % 2 === h).map(pick)).toFixed(4);
  console.log(`${label.padEnd(26)} pages to Indra ${String(n).padStart(2)}  all ${mean(rows.map(pick)).toFixed(4)}  even ${half(0)}  odd ${half(1)}`);
};
report("full pipeline only", (r) => r.full, 0);
report("Indra only", (r) => r.quick, rows.length);
report("best per page (oracle)", (r) => Math.max(r.quick, r.full), rows.filter((r) => r.quick > r.full).length);
for (const conf of [0.9, 0.95, 0.97])
  for (const share of [0.1, 0.2, 0.3, 0.4, 0.5]) {
    report(`conf ${conf} share ${share}`, (r) => (routed(r, conf, share) ? r.quick : r.full), rows.filter((r) => routed(r, conf, share)).length);
  }
