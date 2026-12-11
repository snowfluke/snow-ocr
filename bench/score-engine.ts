// Scores one engine cache alone with the Benchmars replica scorer: mean word
// F1 over the page set, and over its even and odd halves.
// Usage: bun bench/score-engine.ts <cache-dir> [<cache-dir>...]   (BENCH and IMG as in load-cache.ts)
// (throwaway measurement script)
import { scorePage } from "./benchmars-score.ts";
import { loadBench, loadCache } from "./load-cache.ts";

const { items } = await loadBench();
for (const engine of process.argv.slice(2)) {
  const cache = await loadCache(engine);
  const f1s: (number | null)[] = items.map((it) => {
    const r = cache.get(it.id)?.result;
    if (!r) return null;
    return scorePage(r.markdown ?? "", it.reference, it.reference_extra)?.f1 ?? null;
  });
  const mean = (xs: (number | null)[]) => {
    const v = xs.filter((x): x is number => x !== null);
    return v.length ? (v.reduce((a, b) => a + b, 0) / v.length).toFixed(4) : "-";
  };
  const ms = [...cache.values()].map((c) => c.ms).sort((a, b) => a - b);
  console.log(`${engine.padEnd(24)} pages ${f1s.filter((x) => x !== null).length}/${items.length}  F1 ${mean(f1s)}  even ${mean(f1s.filter((_, i) => i % 2 === 0))}  odd ${mean(f1s.filter((_, i) => i % 2 === 1))}  p50 ${ms[Math.floor(ms.length / 2)]?.toFixed(0)} ms`);
}
