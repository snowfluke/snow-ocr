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

export async function loadBench(): Promise<{ items: BenchItem[]; models: { id: string; values: Record<string, number> }[] }> {
  const b = JSON.parse(await readFile(path.join(import.meta.dir, "data/benchmars-ocr.en.json"), "utf8"));
  return { items: b.samples.items, models: b.models };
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
