// Writes the page sets beyond the 86 Benchmars pages, in the Benchmars file
// format, so every bench script reads them with BENCH=<file> IMG=<folder>.
//
//   heldout   bench/data/heldout.en.json: 175 English OmniDocBench pages that
//             are not among the 86, 25 from each source type, fixed seed.
//             References are rebuilt from bench/data/omnidocbench/OmniDocBench.json
//             the way Benchmars builds them (equal word bags on 86 of 86
//             pages). Images: opendatalab/OmniDocBench images/ on Hugging Face,
//             into bench/data/img-heldout (the file names are printed).
//   rest      bench/data/odb-dev.en.json and odb-final.en.json: the other
//             494 English OmniDocBench pages, halved per source type by a
//             fixed seed. Look at the development half only; score the
//             final half once per release candidate. Images: the files
//             listed in bench/data/odb-rest-files.txt, with
//             `bun bench/fetch-hf.ts opendatalab/OmniDocBench bench/data/odb-rest @bench/data/odb-rest-files.txt`.
//   parsebench  bench/data/parsebench.en.json: ParseBench's text pages
//             (llamaindex/ParseBench docs/text) whose reference words are all in
//             the Latin script, 467 of 506. The reference is the page's
//             bag_of_word rule, as Benchmars uses it (equal on its sample
//             pages). Benchmars keeps 420 by a language test it does not
//             publish. Images: page 1 rendered at 200 dpi with
//             `pdftoppm -r 200 -jpeg -jpegopt quality=90 -singlefile -f 1 -l 1`
//             into bench/data/img-parsebench.
//   docparsingbench  bench/data/docparsingbench.en.json: DocParsingBench
//             pages (SoMarkAI/DocParsingBench) whose Markdown has no CJK
//             character. The reference is the Markdown without its HTML
//             tables, which count for precision only. Images:
//             bench/data/docparsingbench/images.
//   docunet-scan    bench/data/docunet-scan.json: the 65 DocUNet flat scans
//             (bench/data/docunet/scan/scan), with no reference: read them
//             first, with run-sdk.ts, to make the photo references.
//   docunet-photo <scan output folder>   bench/data/docunet-photo.json: the
//             130 DocUNet photo crops (bench/data/docunet/crop/crop); the
//             reference of each is snow-ocr's reading of its document's scan.
//
// Usage: bun bench/make-page-sets.ts heldout | rest | parsebench | docparsingbench | docunet-scan | docunet-photo <folder>
import { readdirSync, readFileSync } from "node:fs";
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

/** Source types beyond the seven of the held-out set. */
const OTHER_SOURCES: Record<string, string> = { research_report: "Research report", note: "Handwritten notes" };
const REST_SEED = 20261211;

/**
 * The English OmniDocBench pages that are in neither the 86 Benchmars pages
 * nor the held-out 175, split once by seed into two halves per source type:
 * `odb-dev.en.json` to look at, `odb-final.en.json` to score once per release
 * candidate. The split depends only on OmniDocBench.json and the seed, so it
 * was fixed before any of these images was fetched.
 */
async function rest(): Promise<void> {
  const all: OmniPage[] = JSON.parse(readFileSync(path.join(DATA, "omnidocbench", "OmniDocBench.json"), "utf8"));
  const used = new Set((await loadBench()).items.map((it) => stem(it.input.src)));
  for (const it of JSON.parse(readFileSync(path.join(DATA, "heldout.en.json"), "utf8")).samples.items) used.add(stem(it.input.src));
  const pool = all.filter((p) => p.page_info.page_attribute?.language === "english" && !used.has(stem(p.page_info.image_path)));
  const random = seeded(REST_SEED);
  type Item = { id: string; input: { src: string }; tags: { source: string; layout: string }; reference: string; reference_extra: string; outputs: Record<string, never> };
  const dev: Item[] = [], final: Item[] = [];
  for (const source of [...new Set(pool.map((p) => p.page_info.page_attribute?.data_source ?? ""))].sort()) {
    const pages = pool.filter((p) => (p.page_info.page_attribute?.data_source ?? "") === source).sort((a, b) => a.page_info.image_path.localeCompare(b.page_info.image_path));
    for (let i = pages.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pages[i], pages[j]] = [pages[j]!, pages[i]!];
    }
    pages.forEach((p, i) => {
      const item: Item = { id: stem(p.page_info.image_path), input: { src: p.page_info.image_path }, tags: { source: SOURCES[source] ?? OTHER_SOURCES[source] ?? source, layout: p.page_info.page_attribute?.layout ?? "" }, ...referencesOf(p), outputs: {} };
      (i % 2 === 0 ? dev : final).push(item);
    });
  }
  await write("odb-dev.en.json", dev);
  await write("odb-final.en.json", final);
  await Bun.write(path.join(DATA, "odb-rest-files.txt"), [...dev, ...final].map((it) => `images/${it.input.src}`).join("\n") + "\n");
  console.log(`rest: ${dev.length} development pages, ${final.length} final pages; the image list is bench/data/odb-rest-files.txt`);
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

/** Words in scripts other than Latin: CJK, Hangul, Cyrillic, Arabic, Thai, Devanagari. */
const NON_LATIN = /[\u0400-\u04ff\u0600-\u06ff\u0900-\u097f\u0e00-\u0e7f\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
/** The source of a page id such as `manufacturing_operation_sop_00017`: the name without its number. */
const SOURCE_NUMBER = /_\d+$/;
/** An HTML table in DocParsingBench's Markdown. */
const HTML_TABLE = /<table[\s\S]*?<\/table>/gi;

async function parsebench(): Promise<void> {
  type Rule = { pdf: string; type: string; rule: string };
  const rows: Rule[] = readFileSync(path.join(DATA, "parsebench", "text_content.jsonl"), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const items = [];
  for (const r of rows) {
    if (r.type !== "missing_word_percent") continue;
    const bag: Record<string, number> = JSON.parse(r.rule).bag_of_word;
    if (Object.keys(bag).some((w) => NON_LATIN.test(w))) continue;
    const name = stem(r.pdf);
    const reference = Object.entries(bag).flatMap(([w, n]) => Array(n).fill(w)).join(" ");
    items.push({ id: `pb__${name}`, input: { src: `${name}.jpg` }, tags: { source: `pb:${name.split("__")[0]}`, layout: "" }, reference, reference_extra: "", outputs: {} });
  }
  console.log(`parsebench: ${items.length} pages`);
  await write("parsebench.en.json", items);
}

async function docparsingbench(): Promise<void> {
  const dir = path.join(DATA, "docparsingbench");
  const images = new Map(readdirSync(path.join(dir, "images")).map((f) => [stem(f), f]));
  const items = [];
  for (const f of readdirSync(path.join(dir, "markdowns")).sort()) {
    const markdown = readFileSync(path.join(dir, "markdowns", f), "utf8");
    const image = images.get(stem(f));
    if (!image || CJK.test(markdown)) continue;
    // Tables count for precision only, as on OmniDocBench; taking them out first also keeps a `$` in a cell from pairing with one in the prose.
    const reference = markdown.replace(HTML_TABLE, " ");
    const reference_extra = (markdown.match(HTML_TABLE) ?? []).join("\n");
    items.push({ id: `dpb__${stem(f)}`, input: { src: image }, tags: { source: `dpb:${stem(f).replace(SOURCE_NUMBER, "")}`, layout: "" }, reference, reference_extra, outputs: {} });
  }
  console.log(`docparsingbench: ${items.length} pages`);
  await write("docparsingbench.en.json", items);
}

const [set, arg] = process.argv.slice(2);
if (set === "heldout") await heldout();
else if (set === "rest") await rest();
else if (set === "parsebench") await parsebench();
else if (set === "docparsingbench") await docparsingbench();
else if (set === "docunet-scan") await docunetScan();
else if (set === "docunet-photo" && arg) await docunetPhoto(arg);
else throw new Error("usage: bun bench/make-page-sets.ts heldout | rest | parsebench | docparsingbench | docunet-scan | docunet-photo <scan output folder>");
