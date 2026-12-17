// Loads cached engine results keyed by page id, for offline fusion experiments.
import { readFile, readdir } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import type { BenchItem } from "./benchmars-score.ts";

/** Page ids can exceed the file-name limit, so the cache is keyed by a hash of the id. */
export const cacheKey = (id: string) => createHash("sha1").update(id).digest("hex").slice(0, 20);

/**
 * Page images. The default is the site's 1,000 px previews; `IMG=data/img-orig`
 * reads the OmniDocBench originals (1,100 to 5,000 px wide). Results from the
 * originals carry `imageTag`.
 */
const IMAGE_DIR = path.join(import.meta.dir, process.env.IMG ?? "data/img");
export const imageTag = process.env.IMG ? `-${path.basename(process.env.IMG)}` : "";
export const pageImage = (src: string) => path.join(IMAGE_DIR, path.basename(src));
/** The page set: BENCH=data/heldout.en.json reads the held-out OmniDocBench pages (bench/README.md). */
const BENCH_FILE = process.env.BENCH ?? "data/benchmars-ocr.en.json";

const SHARD_SPEC = /^(\d+)\/(\d+)$/;

/**
 * Part `k` of `n` of a list ("k/n", k from 0): every nth item from the kth, so `n` machines
 * can split one page set. Undefined or empty keeps the whole list.
 */
export function shard<T>(items: T[], spec: string | undefined): T[] {
  if (!spec) return items;
  const m = spec.match(SHARD_SPEC);
  const k = Number(m?.[1]), n = Number(m?.[2]);
  if (!m || n < 1 || k >= n) throw new Error(`SHARD must be k/n with 0 <= k < n, got ${spec}`);
  return items.filter((_, i) => i % n === k);
}

/** The page set, or with SHARD=k/n (bench/colab/README.md) part k of it. */
export async function loadBench(): Promise<{ items: BenchItem[]; models: { id: string; values: Record<string, number> }[] }> {
  const b = JSON.parse(await readFile(path.join(import.meta.dir, BENCH_FILE), "utf8"));
  return { items: shard(b.samples.items, process.env.SHARD), models: b.models };
}

export async function loadCache(engine: string): Promise<Map<string, { ms: number; error: string | null; result: any }>> {
  const dir = path.join(import.meta.dir, "cache", engine);
  const out = new Map();
  for (const f of await readdir(dir).catch(() => [])) {
    if (f.startsWith("_") || !f.endsWith(".json")) continue;
    const c = JSON.parse(await readFile(path.join(dir, f), "utf8"));
    out.set(c.id, c);
  }
  return out;
}
