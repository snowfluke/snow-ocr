// Attributes snow-ocr's extra and missing words on OmniDocBench pages to the
// region type OmniDocBench annotates there (figure, text_block, table, ...),
// and to the kind of block snow-ocr printed. It answers "where do the extra
// words come from" without opening pages one by one.
// Usage: bun bench/attribute-odb.ts <set file in bench/data>:<run folder in bench/out> [...]   (run-sdk.ts with BLOCKS=1)
//        WORST=n also lists the n pages that lose most, with their words by region.
// (throwaway measurement script)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { scorePage, words, type BenchItem } from "./benchmars-score.ts";
import { cacheKey } from "./load-cache.ts";
import type { Block, Line } from "../src/page/types.ts";

type Region = { cat: string; x0: number; y0: number; x1: number; y1: number; text: string };
type OdbPage = { layout_dets: { category_type: string; poly: number[]; text?: string; html?: string; latex?: string }[]; page_info: { image_path: string; width: number; height: number } };

const DATA = path.join(import.meta.dir, "data");
const odb = new Map<string, OdbPage>();
for (const p of JSON.parse(readFileSync(path.join(DATA, "omnidocbench", "OmniDocBench.json"), "utf8")) as OdbPage[]) odb.set(stem(p.page_info.image_path), p);

function stem(file: string): string {
  return path.basename(file).replace(/\.(png|jpe?g)$/i, "");
}
function regionsOf(p: OdbPage): Region[] {
  return p.layout_dets.map((d) => {
    const xs = d.poly.filter((_, i) => i % 2 === 0), ys = d.poly.filter((_, i) => i % 2 === 1);
    return { cat: d.category_type, x0: Math.min(...xs), y0: Math.min(...ys), x1: Math.max(...xs), y1: Math.max(...ys), text: d.text ?? d.html ?? "" };
  });
}
/** The smallest annotated region that holds the point, or "none". */
function categoryAt(regions: readonly Region[], x: number, y: number): string {
  let best: Region | null = null;
  for (const r of regions) {
    if (x < r.x0 || x > r.x1 || y < r.y0 || y > r.y1) continue;
    if (!best || (r.x1 - r.x0) * (r.y1 - r.y0) < (best.x1 - best.x0) * (best.y1 - best.y0)) best = r;
  }
  return best?.cat ?? "none";
}

type Printed = { text: string; cx: number; cy: number; kind: string };
const lineText = (l: Line) => l.segments.filter((s) => s.kind === "text").map((s) => s.text).join(" ");
function lineCentre(l: Line): [number, number] {
  const x0 = Math.min(...l.segments.map((s) => s.box.x0)), x1 = Math.max(...l.segments.map((s) => s.box.x1));
  const y0 = Math.min(...l.segments.map((s) => s.box.y0)), y1 = Math.max(...l.segments.map((s) => s.box.y1));
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}
/** What the Markdown prints, one entry per line (or per table, code block), with where it sits. */
function printedOf(blocks: readonly Block[]): Printed[] {
  const out: Printed[] = [];
  for (const b of blocks) {
    const centre: [number, number] = [(b.box.x0 + b.box.x1) / 2, (b.box.y0 + b.box.y1) / 2];
    if (b.kind === "table") out.push({ text: b.html, cx: centre[0], cy: centre[1], kind: "table" });
    else if (b.kind === "code") out.push({ text: b.code, cx: centre[0], cy: centre[1], kind: "code" });
    else if (b.kind === "formula") continue;
    else if (b.kind === "figure" && !b.textIsContent) continue;
    else if (b.kind === "text" && b.role === "unread-formula") continue;
    else for (const l of b.lines) {
      if (l.segments.length === 0) continue;
      const [cx, cy] = lineCentre(l);
      out.push({ text: lineText(l), cx, cy, kind: b.kind === "text" ? `text:${b.role}` : b.kind === "figure" ? "figure:content" : b.kind });
    }
  }
  return out;
}

/** Regions whose words the reference never holds: words printed there are checked last, so they take the blame for a surplus. */
const NOT_CONTENT = new Set(["figure", "abandon", "chart_mask", "table_mask", "text_mask", "need_mask", "unknown_mask", "organic_chemical_formula_mask", "algorithm_mask", "none"]);
const FURNITURE = new Set(["header", "footer", "page_number", "page_footnote"]);
const suspicion = (cat: string) => (NOT_CONTENT.has(cat) ? 2 : FURNITURE.has(cat) ? 1 : 0);

const bag = (ws: string[]) => {
  const m = new Map<string, number>();
  for (const w of ws) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
};
const take = (m: Map<string, number>, w: string) => {
  const c = m.get(w) ?? 0;
  if (c > 0) m.set(w, c - 1);
  return c > 0;
};

type PageRow = { id: string; route: string; src: string; f1: number; precision: number; recall: number; fp: Map<string, string[]>; fn: Map<string, string[]>; unmatched: number };
const pagesOut: PageRow[] = [];
const fpBy = new Map<string, number>(), fnBy = new Map<string, number>();
const add = (m: Map<string, number>, k: string, n: number) => m.set(k, (m.get(k) ?? 0) + n);

for (const arg of process.argv.slice(2)) {
  const [setFile, dir] = arg.split(":") as [string, string];
  const items = JSON.parse(readFileSync(path.join(DATA, setFile), "utf8")).samples.items as BenchItem[];
  for (const it of items) {
    const file = path.join(import.meta.dir, "out", dir, `${cacheKey(it.id)}.blocks.json`);
    const page = odb.get(stem(it.input.src));
    if (!existsSync(file) || !page) continue;
    const dump = JSON.parse(readFileSync(file, "utf8")) as { source: string; width: number; height: number; blocks: Block[] };
    const md = readFileSync(file.replace(".blocks.json", ".md"), "utf8");
    const score = scorePage(md, it.reference, it.reference_extra);
    if (!score) continue;
    // Annotations are in the pixels of the original image; a straightened page is larger, so scale by width.
    const k = page.page_info.width / dump.width;
    const regions = regionsOf(page);
    const printed = printedOf(dump.blocks).map((p) => ({ ...p, cat: categoryAt(regions, p.cx * k, p.cy * k) }));

    // Extra and missing words are counted on the Markdown, as the scorer does.
    const out = words(md);
    const all = bag([...words(it.reference), ...words(it.reference_extra ?? "")]);
    const need = bag(words(it.reference));
    const extra = new Map<string, number>();
    for (const w of out) {
      if (!take(all, w)) extra.set(w, (extra.get(w) ?? 0) + 1);
      take(need, w);
    }
    // Each extra word goes to a printed line that holds it, the most suspicious region first.
    const fp = new Map<string, string[]>();
    for (const p of [...printed].sort((a, b) => suspicion(b.cat) - suspicion(a.cat))) {
      for (const w of words(p.text)) {
        if (!take(extra, w)) continue;
        const key = `${p.cat} <- ${p.kind}`;
        (fp.get(key) ?? fp.set(key, []).get(key)!).push(w);
      }
    }
    const unlocated = [...extra].flatMap(([w, c]) => Array<string>(c).fill(w));
    if (unlocated.length) fp.set("(in no printed line: joined or repaired words)", unlocated);
    // Each missing word goes to an annotated region whose text holds it.
    const fn = new Map<string, string[]>();
    for (const r of regions) {
      const covered = printed.some((p) => p.cx * k >= r.x0 && p.cx * k <= r.x1 && p.cy * k >= r.y0 && p.cy * k <= r.y1);
      for (const w of words(r.text)) {
        if (!take(need, w)) continue;
        const key = `${r.cat} (${covered ? "printed there" : "nothing printed there"})`;
        (fn.get(key) ?? fn.set(key, []).get(key)!).push(w);
      }
    }
    const rest = [...need].flatMap(([w, c]) => Array<string>(c).fill(w));
    if (rest.length) fn.set("(not in an annotation's text)", rest);
    const unmatched = unlocated.length;
    for (const [key, ws] of fp) add(fpBy, `${dump.source} | ${key}`, ws.length);
    for (const [key, ws] of fn) add(fnBy, `${dump.source} | ${key}`, ws.length);
    pagesOut.push({ id: it.id, route: dump.source, src: it.tags.source, ...score, fp, fn, unmatched });
  }
}

const table = (title: string, m: Map<string, number>) => {
  const total = [...m.values()].reduce((a, b) => a + b, 0);
  console.log(`\n${title}: ${total} words`);
  for (const [k, n] of [...m].sort((a, b) => b[1] - a[1]).slice(0, 40)) console.log(`${String(n).padStart(6)}  ${((n / total) * 100).toFixed(1).padStart(5)}%  ${k}`);
};
console.log(`${pagesOut.length} pages; mean F1 ${(pagesOut.reduce((s, p) => s + p.f1, 0) / pagesOut.length).toFixed(4)}; extra words found in no printed line: ${pagesOut.reduce((s, p) => s + p.unmatched, 0)}`);
table("Extra words by route | OmniDocBench region <- snow-ocr block", fpBy);
table("Missing words by route | OmniDocBench region", fnBy);

// CLASS=<text> lists the most frequent words of the extra-word classes whose name holds the text, and the pages they come from.
if (process.env.CLASS) {
  const freq = new Map<string, number>(), perPage = new Map<string, number>();
  for (const p of pagesOut) for (const [k, ws] of p.fp) {
    if (!`${p.route} | ${k}`.includes(process.env.CLASS)) continue;
    for (const w of ws) add(freq, w, 1);
    add(perPage, `${p.id.slice(0, 60)} [${p.src}]`, ws.length);
  }
  const shape = { "one letter": 0, "digits only": 0, "2-3 letters": 0, "longer words": 0 };
  for (const [w, n] of freq) shape[/^\p{N}+$/u.test(w) ? "digits only" : w.length === 1 ? "one letter" : w.length <= 3 ? "2-3 letters" : "longer words"] += n;
  console.log(`\nClass "${process.env.CLASS}":`, JSON.stringify(shape));
  console.log("top words:", [...freq].sort((a, b) => b[1] - a[1]).slice(0, 60).map(([w, n]) => `${w}:${n}`).join(" "));
  console.log("top pages:\n  " + [...perPage].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${n}  ${k}`).join("\n  "));
}

// POOL=1: for each OmniDocBench region type, the page-points a perfect rule would gain by not printing the extra words there.
if (process.env.POOL) {
  const pool = new Map<string, { points: number; pages: number; words: number }>();
  for (const p of pagesOut) {
    const perRegion = new Map<string, number>();
    for (const [k, ws] of p.fp) add(perRegion, k.split(" <- ")[0]!, ws.length);
    // precision = hit / printed; without n extra words it is hit / (printed - n)
    const extraAll = [...p.fp.values()].reduce((n, ws) => n + ws.length, 0);
    const printed = p.precision < 1 ? extraAll / (1 - p.precision) : 0;
    for (const [region, n] of perRegion) {
      if (!printed) continue;
      const precision = (p.precision * printed) / (printed - n);
      const f1 = (2 * precision * p.recall) / (precision + p.recall || 1);
      const e = pool.get(region) ?? { points: 0, pages: 0, words: 0 };
      e.points += f1 - p.f1; e.words += n; if (f1 - p.f1 > 0.005) e.pages++;
      pool.set(region, e);
    }
  }
  console.log("\nPage-points if the extra words of one region type were not printed (pages gaining over 0.005):");
  for (const [k, e] of [...pool].sort((a, b) => b[1].points - a[1].points).slice(0, 14)) console.log(`${e.points.toFixed(2).padStart(6)}  ${String(e.pages).padStart(3)} pages  ${String(e.words).padStart(5)} words  ${k}`);
}

// MISSING=<text>: pages with the most missing words in the region classes whose name holds the text.
if (process.env.MISSING) {
  const perPage: [number, string, string][] = [];
  let points = 0;
  for (const p of pagesOut) {
    const ws = [...p.fn].filter(([k]) => k.includes(process.env.MISSING!)).flatMap(([, w]) => w);
    if (!ws.length) continue;
    // recall = hit / ref; with n more words read it is (hit + n) / ref
    const missingAll = [...p.fn.values()].reduce((n, w) => n + w.length, 0);
    const ref = p.recall < 1 ? missingAll / (1 - p.recall) : 0;
    const recall = ref ? p.recall + ws.length / ref : p.recall;
    const f1 = (2 * p.precision * recall) / (p.precision + recall || 1);
    points += f1 - p.f1;
    perPage.push([ws.length, `${p.id.slice(0, 56)} [${p.src}, ${p.route}] F1 ${p.f1.toFixed(3)} -> ${f1.toFixed(3)}`, ws.slice(0, 22).join(" ")]);
  }
  console.log(`\nMissing words in "${process.env.MISSING}": ${perPage.length} pages, ${points.toFixed(2)} page-points if all were read`);
  for (const [n, k, w] of perPage.sort((a, b) => b[0] - a[0]).slice(0, 16)) console.log(`${String(n).padStart(5)}  ${k}\n         ${w}`);
}

const worst = Number(process.env.WORST ?? 0);
for (const p of [...pagesOut].sort((a, b) => a.f1 - b.f1).slice(0, worst)) {
  console.log(`\n${p.id} [${p.src}, ${p.route}] F1 ${p.f1.toFixed(3)} P ${p.precision.toFixed(3)} R ${p.recall.toFixed(3)}`);
  for (const [k, ws] of p.fp) console.log(`   extra   ${k} (${ws.length}): ${ws.slice(0, 25).join(" ")}`);
  for (const [k, ws] of p.fn) console.log(`   missing ${k} (${ws.length}): ${ws.slice(0, 25).join(" ")}`);
}
