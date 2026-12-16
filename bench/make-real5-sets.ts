// Builds the Real5-OmniDocBench photo sets (huggingface.co/datasets/PaddlePaddle/Real5-OmniDocBench,
// Apache-2.0): phone photos of OmniDocBench v1.5 pages. Only pages of sets already read in tuning
// (benchmars-ocr, heldout, odb-dev) are listed, so photos of the sealed final half are never fetched.
// Writes data/real5-plan.json (files to fetch, with size and sha256) and data/real5-<condition>.en.json,
// whose items keep the digital page's id and references and read data/real5/<condition>/<cacheKey>.<ext>.
// Usage: bun bench/make-real5-sets.ts   then   bun bench/fetch-real5.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { cacheKey } from "./load-cache.ts";

const LISTING = "https://huggingface.co/api/datasets/PaddlePaddle/Real5-OmniDocBench?blobs=true";
/** The phone-camera conditions; Scanning and Screen-Photography are not fetched. */
const CONDITIONS = ["Warping", "Illumination", "Skew"] as const;
const READ_SETS = [
  ["benchmars-ocr", "orig"],
  ["heldout", "heldout"],
  ["odb-dev", "dev"],
] as const;
/** 74 of the 510 read pages (all `page-<uuid>` ids) are not in Real5. */
const EXPECTED_PAGES = 436;
const EXTENSION = /\.[^.]+$/;

interface Sibling { rfilename: string; size: number; lfs?: { sha256: string } }
interface BenchItem { id: string; input: { src: string }; tags: Record<string, string>; reference: string; reference_extra: string }
export interface Real5File { condition: string; id: string; hfPath: string; file: string; size: number; sha256: string }

const listing = (await (await fetch(LISTING)).json()) as { siblings: Sibling[] };
const byStem = new Map<string, Sibling>();
for (const s of listing.siblings) {
  const [folder, name] = s.rfilename.split("/");
  if (name) byStem.set(`${folder}/${name.replace(EXTENSION, "")}`, s);
}

const dataDir = path.join(import.meta.dir, "data");
const pages: { split: string; item: BenchItem }[] = [];
for (const [file, split] of READ_SETS) {
  const items: BenchItem[] = JSON.parse(await readFile(path.join(dataDir, `${file}.en.json`), "utf8")).samples.items;
  for (const item of items) if (byStem.has(`Real5-OmniDocBench-${CONDITIONS[0]}/${item.id}`)) pages.push({ split, item });
}
if (pages.length !== EXPECTED_PAGES) throw new Error(`expected ${EXPECTED_PAGES} pages in Real5, found ${pages.length}`);

const plan: Real5File[] = [];
for (const condition of CONDITIONS) {
  const items: BenchItem[] = [];
  for (const { split, item } of pages) {
    const s = byStem.get(`Real5-OmniDocBench-${condition}/${item.id}`);
    if (!s?.lfs) throw new Error(`no ${condition} photo with a hash for ${item.id}`);
    // ASCII file names: Windows tools break on the Chinese characters in some ids.
    const file = `${cacheKey(item.id)}.${s.rfilename.split(".").pop()}`;
    plan.push({ condition, id: item.id, hfPath: s.rfilename, file: `${condition}/${file}`, size: s.size, sha256: s.lfs.sha256 });
    items.push({ ...item, input: { src: file }, tags: { ...item.tags, split, condition } });
  }
  await writeFile(path.join(dataDir, `real5-${condition.toLowerCase()}.en.json`), JSON.stringify({ samples: { items }, models: [] }));
}
await writeFile(path.join(dataDir, "real5-plan.json"), JSON.stringify(plan));
const gb = plan.reduce((s, f) => s + f.size, 0) / 1e9;
console.log(`${pages.length} pages x ${CONDITIONS.length} conditions = ${plan.length} files, ${gb.toFixed(2)} GB`);
