// Where a pipeline's word errors could be fixed from: missed reference words
// that Indra's or Paddle's own reading has, and added words that one engine
// does not have (bag of words, as the scorer counts them).
// Usage: bun bench/word-sources.ts <folder> <indra cache> <paddle cache>
import { readFile } from "node:fs/promises";
import path from "node:path";
import { words } from "./benchmars-score.ts";
import { cacheKey, loadBench, loadCache } from "./load-cache.ts";

const [dir, indraName, paddleName] = process.argv.slice(2);
if (!dir || !indraName || !paddleName) throw new Error("usage: bun bench/word-sources.ts <folder> <indra cache> <paddle cache>");
const { items } = await loadBench();
const [indra, paddle] = await Promise.all([loadCache(indraName), loadCache(paddleName)]);
const bag = (t: string) => words(t).reduce((m, w) => m.set(w, (m.get(w) ?? 0) + 1), new Map<string, number>());
const minus = (a: Map<string, number>, b: Map<string, number>) => new Map([...a].map(([w, k]) => [w, Math.max(0, k - (b.get(w) ?? 0))] as const).filter(([, k]) => k > 0));
const and = (a: Map<string, number>, b: Map<string, number>) => [...a].reduce((s, [w, k]) => s + Math.min(k, b.get(w) ?? 0), 0);
const size = (a: Map<string, number>) => [...a.values()].reduce((s, k) => s + k, 0);
const t = { ref: 0, missed: 0, missedInIndra: 0, missedInPaddle: 0, out: 0, added: 0, addedNotIndra: 0, addedNotPaddle: 0 };
for (const it of items) {
  const out = await readFile(path.join(dir, `${cacheKey(it.id)}.md`), "utf8").catch(() => null);
  const i = indra.get(it.id)?.result, p = paddle.get(it.id)?.result;
  if (out === null || !i || !p) continue;
  const ref = bag(it.reference), all = bag(`${it.reference}\n${it.reference_extra}`), got = bag(out);
  const ib = bag(i.markdown ?? i.text), pb = bag(p.markdown ?? p.text);
  const missed = minus(ref, got), added = minus(got, all);
  t.ref += size(ref); t.out += size(got); t.missed += size(missed); t.added += size(added);
  t.missedInIndra += and(missed, minus(ib, got)); t.missedInPaddle += and(missed, minus(pb, got));
  t.addedNotIndra += size(minus(added, ib)); t.addedNotPaddle += size(minus(added, pb));
}
console.log(t);
console.log(`missed ${(t.missed / t.ref * 100).toFixed(1)}% of reference words; Indra has ${(t.missedInIndra / t.missed * 100).toFixed(0)}% of them, Paddle ${(t.missedInPaddle / t.missed * 100).toFixed(0)}%`);
console.log(`added ${(t.added / t.out * 100).toFixed(1)}% of output words; ${(t.addedNotIndra / t.added * 100).toFixed(0)}% are not in Indra's reading, ${(t.addedNotPaddle / t.added * 100).toFixed(0)}% not in Paddle's`);
