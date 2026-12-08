// Writes the page sets beyond the 86 Benchmars pages, in the Benchmars file
// format, so every bench script reads them with BENCH=<file> IMG=<folder>.
//
//   heldout   bench/data/heldout.en.json: 175 English OmniDocBench pages that
//             are not among the 86, 25 from each source type, fixed seed.
//             References are rebuilt from bench/data/omnidocbench/OmniDocBench.json
//             the way Benchmars builds them (equal word bags on 86 of 86
//             pages). Images: opendatalab/OmniDocBench images/ on Hugging Face,
//             into bench/data/img-heldout (the file names are printed).
//   docunet-scan    bench/data/docunet-scan.json: the 65 DocUNet flat scans
//             (bench/data/docunet/scan/scan), with no reference: read them
//             first, with run-sdk.ts, to make the photo references.
//   docunet-photo <scan output folder>   bench/data/docunet-photo.json: the
//             130 DocUNet photo crops (bench/data/docunet/crop/crop); the
//             reference of each is snow-ocr's reading of its document's scan.
//
// Usage: bun bench/make-page-sets.ts heldout | docunet-scan | docunet-photo <folder>
import { readFileSync } from "node:fs";
import path from "node:path";
import { words } from "./benchmars-score.ts";
import { cacheKey, loadBench } from "./load-cache.ts";

const DATA = path.join(import.meta.dir, "data");
const write = (name: string, items: unknown[]) => Bun.write(path.join(DATA, name), JSON.stringify({ samples: { items }, models: [] }));
const stem = (f: string) => path.basename(f).replace(/\.[a-z]+$/i, "");

type OmniBlock = { category_type: string; ignore?: boolean; order?: number; text?: string; latex?: string; html?: string };
type OmniPage = { layout_dets: OmniBlock[]; page_info: { image_path: string; page_attribute?: { language?: string; data_source?: string; layout?: string } } };

/** Blocks Benchmars scores for precision only (reference_extra). */
const EXTRA = new Set(["header", "footer", "page_number", "abandon", "table"]);
const SOURCES: Record<string, string> = { PPT2PDF: "Slides", academic_literature: "Academic paper", book: "Book", colorful_textbook: "Textbook", exam_paper: "Exam paper", magazine: "Magazine", newspaper: "Newspaper" };
const PER_SOURCE = 25;
const SEED = 20261208;

/** mulberry32: a small seeded generator, so the same pages come out every time. */
function seeded(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Benchmars' reference and reference_extra for one OmniDocBench page. */
function referencesOf(page: OmniPage): { reference: string; reference_extra: string } {
  const blocks = page.layout_dets.filter((d) => !d.ignore).sort((a, b) => (a.order ?? Infinity) - (b.order ?? Infinity));
  const text = (d: OmniBlock) => d.text ?? d.latex ?? d.html ?? "";
  return {
    reference: blocks.filter((d) => !EXTRA.has(d.category_type)).map(text).join("\n\n"),
    reference_extra: blocks.filter((d) => EXTRA.has(d.category_type)).map(text).join("\n\n"),
  };
}

async function heldout(): Promise<void> {
  const all: OmniPage[] = JSON.parse(readFileSync(path.join(DATA, "omnidocbench", "OmniDocBench.json"), "utf8"));
  const used = new Set((await loadBench()).items.map((it) => stem(it.input.src)));
  const random = seeded(SEED);
  const items = [];
  for (const [source, label] of Object.entries(SOURCES)) {
    const pool = all.filter((p) => p.page_info.page_attribute?.language === "english" && p.page_info.page_attribute?.data_source === source && !used.has(stem(p.page_info.image_path)));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j]!, pool[i]!];
    }
    let n = 0;
    for (const p of pool) {
      const refs = referencesOf(p);
      if (words(refs.reference).length < 5) continue;
      items.push({ id: stem(p.page_info.image_path), input: { src: p.page_info.image_path }, tags: { source: label, layout: p.page_info.page_attribute?.layout ?? "" }, ...refs, outputs: {} });
      if (++n === PER_SOURCE) break;
    }
  }
  await write("heldout.en.json", items);
  for (const it of items) console.log(it.input.src);
}

async function docunetScan(): Promise<void> {
  const items = Array.from({ length: 65 }, (_, i) => ({ id: `docunet-scan-${i + 1}`, input: { src: `${i + 1}.png` }, tags: { source: "scan", layout: "" }, reference: "none", reference_extra: "", outputs: {} }));
  await write("docunet-scan.json", items);
}

async function docunetPhoto(scanOut: string): Promise<void> {
  const items = [];
  for (let n = 1; n <= 65; n++) {
    const reference = readFileSync(path.join(scanOut, `${cacheKey(`docunet-scan-${n}`)}.md`), "utf8");
    for (const k of [1, 2]) items.push({ id: `docunet-${n}_${k}`, input: { src: `${n}_${k} copy.png` }, tags: { source: `photo ${k}`, layout: "" }, reference, reference_extra: "", outputs: {} });
  }
  await write("docunet-photo.json", items);
}

const [set, arg] = process.argv.slice(2);
if (set === "heldout") await heldout();
else if (set === "docunet-scan") await docunetScan();
else if (set === "docunet-photo" && arg) await docunetPhoto(arg);
else throw new Error("usage: bun bench/make-page-sets.ts heldout | docunet-scan | docunet-photo <scan output folder>");
