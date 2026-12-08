// Compares a local engine cache with the engine's published run, page by page.
// On the OmniDocBench originals every page matched within 0.002 for Paddle
// and Indra, which showed that Benchmars reads the originals.
// Usage: bun bench/offset-probe.ts <cache> <published id>   (LIST=1 prints the largest gaps)
import { scorePage, words } from "./benchmars-score.ts";
import { loadBench, loadCache } from "./load-cache.ts";

const [cacheName, published] = process.argv.slice(2);
if (!cacheName || !published) throw new Error("usage: bun bench/offset-probe.ts <cache> <published id>");
const { items } = await loadBench();
const local = await loadCache(cacheName);
type Row = { id: string; pub: number; loc: number; onlyPub: string[]; onlyLoc: string[] };
const rows: Row[] = [];
const bag = (ws: string[]) => ws.reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map<string, number>());
for (const it of items) {
  const pubText = (it as { outputs?: Record<string, { text?: string }> }).outputs?.[published]?.text;
  const loc = local.get(it.id)?.result;
  const locText: unknown = loc?.markdown ?? loc?.text;
  if (typeof pubText !== "string" || typeof locText !== "string") continue;
  const p = scorePage(pubText, it.reference, it.reference_extra), l = scorePage(locText, it.reference, it.reference_extra);
  if (!p || !l) continue;
  const pc = bag(words(pubText)), lc = bag(words(locText));
  rows.push({
    id: it.id,
    pub: p.f1,
    loc: l.f1,
    onlyPub: [...pc].filter(([w, n]) => n > (lc.get(w) ?? 0)).map(([w]) => w),
    onlyLoc: [...lc].filter(([w, n]) => n > (pc.get(w) ?? 0)).map(([w]) => w),
  });
}
const mean = (k: "pub" | "loc") => rows.reduce((s, r) => s + r[k], 0) / rows.length;
console.log(`pages ${rows.length}  published ${mean("pub").toFixed(4)}  local ${mean("loc").toFixed(4)}`);
console.log(`within 0.002: ${rows.filter((r) => Math.abs(r.loc - r.pub) < 0.002).length}, local better: ${rows.filter((r) => r.loc - r.pub >= 0.002).length}, published better: ${rows.filter((r) => r.pub - r.loc >= 0.002).length}`);
if (process.env.LIST) {
  for (const r of [...rows].sort((a, b) => Math.abs(b.loc - b.pub) - Math.abs(a.loc - a.pub)).slice(0, 12)) {
    console.log(`${(r.loc - r.pub).toFixed(3)} ${r.id.slice(0, 40)} | only published: ${r.onlyPub.slice(0, 8).join(" ")} | only local: ${r.onlyLoc.slice(0, 8).join(" ")}`);
  }
}
