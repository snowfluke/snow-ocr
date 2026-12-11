// Simulates "this kind of block is not printed" on saved runs, without reading
// a page again: the words of the chosen blocks are taken out of the page's
// Markdown word bag, and the page is scored as the scorer would.
// It needs run-sdk.ts output with BLOCKS=1. Block words that the Markdown
// writer joined or repaired are not found in the bag and stay, so a result
// here is a little below what the real rule gives.
// Usage: bun bench/simulate-drop.ts <set file in bench/data>:<run folder in bench/out>[:<site weight>] [...]
//        RULE=<name> picks one rule; without it every rule is listed. SRC=<text> keeps the pages whose source holds the text.
// (throwaway measurement script)
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { words, type BenchItem } from "./benchmars-score.ts";
import { cacheKey } from "./load-cache.ts";
import type { Block } from "../src/page/types.ts";

/** A block as dumped, with the labels a bench build of src attaches (`debug`). */
type Dumped = Block & { debug?: { label?: string; score?: number } };
type PageDump = { source: string; width: number; height: number; blocks: Dumped[] };
type Ctx = { page: PageDump; block: Dumped; areaShare: number; top: number; bottom: number; bodyWords: number };

const blockText = (b: Dumped): string =>
  b.kind === "table" ? b.html : b.kind === "code" ? b.code : b.kind === "formula" ? "" : b.lines.map((l) => l.segments.filter((s) => s.kind === "text").map((s) => s.text).join(" ")).join(" ");
const printed = (b: Dumped) => !(b.kind === "figure" && !b.textIsContent) && !(b.kind === "text" && b.role === "unread-formula") && b.kind !== "formula";
const isFurniture = (b: Dumped) => b.kind === "text" && b.role === "furniture";

/** A text line with no letter of at least 3 in a row: axis ticks, legend ranges, table-like numbers. */
const NO_WORD = /^[^\p{L}]*(?:\p{L}{1,2}[^\p{L}]+)*\p{L}{0,2}[^\p{L}]*$/u;
/** True when the block's centre is inside a left-out figure's box grown by `grow` of its size on each side. */
function besideFigure(c: Ctx, grow: number): boolean {
  const cx = (c.block.box.x0 + c.block.box.x1) / 2, cy = (c.block.box.y0 + c.block.box.y1) / 2;
  return c.page.blocks.some((f) => {
    if (f.kind !== "figure" || f.textIsContent) return false;
    const gx = (f.box.x1 - f.box.x0) * grow, gy = (f.box.y1 - f.box.y0) * grow;
    return cx >= f.box.x0 - gx && cx <= f.box.x1 + gx && cy >= f.box.y0 - gy && cy <= f.box.y1 + gy;
  });
}
const isLooseText = (b: Dumped) => b.kind === "text" && (b.role === "other" || b.role === "list" || b.role === "paragraph");
const allLinesNoWord = (b: Dumped) => b.kind === "text" && b.lines.length > 0 && b.lines.every((l) => NO_WORD.test(l.segments.map((s) => s.text).join(" ")));

/** Each rule says which printed blocks it would leave out. */
const RULES: Record<string, (c: Ctx) => boolean> = {
  "fused: unassigned text beside a left-out figure (box grown 10%)": (c) => c.block.kind === "text" && c.block.debug?.label === "unassigned" && besideFigure(c, 0.1),
  "fused: unassigned text beside a left-out figure (box grown 30%)": (c) => c.block.kind === "text" && c.block.debug?.label === "unassigned" && besideFigure(c, 0.3),
  "fused: text without a word of 3 letters, beside a left-out figure (30%)": (c) => isLooseText(c.block) && allLinesNoWord(c.block) && besideFigure(c, 0.3),
  "fused: text without a word of 3 letters, on a page with a left-out figure": (c) => isLooseText(c.block) && allLinesNoWord(c.block) && c.page.blocks.some((f) => f.kind === "figure" && !f.textIsContent),
  "fused: text without a word of 3 letters": (c) => c.page.source.startsWith("fusion") && isLooseText(c.block) && allLinesNoWord(c.block),
  "furniture: all": (c) => isFurniture(c.block),
  "furniture: in the top 12% of the page": (c) => isFurniture(c.block) && c.bottom <= 0.12,
  "furniture: in the bottom 12% of the page": (c) => isFurniture(c.block) && c.top >= 0.88,
  "furniture: page numbers (Paddle label number)": (c) => isFurniture(c.block) && c.block.debug?.label === "number",
  "furniture: on pages read at 2x": (c) => isFurniture(c.block) && c.page.source.endsWith("upscaled"),
  "Indra route: blocks Indra labels Table": (c) => c.page.source.startsWith("indra") && c.block.debug?.label === "Table",
  "fused: figures kept as content (40% rule)": (c) => c.block.kind === "figure",
  "fused: figures kept as content with label chart": (c) => c.block.kind === "figure" && c.block.debug?.label === "chart",
  "fused: tables with structure score < 0.9": (c) => c.block.kind === "table" && (c.block.debug?.score ?? 1) < 0.9,
  "fused: tables with structure score < 0.98": (c) => c.block.kind === "table" && (c.block.debug?.score ?? 1) < 0.98,
  "fused: text with role other (label unassigned)": (c) => c.block.kind === "text" && c.block.role === "other" && c.block.debug?.label === "unassigned",
  "fused: unassigned text, one line of 1 or 2 words": (c) => c.block.kind === "text" && c.block.debug?.label === "unassigned" && c.block.lines.length === 1 && words(blockText(c.block)).length <= 2,
  "fused: tables": (c) => c.page.source.startsWith("fusion") && c.block.kind === "table",
  "fused: captions and footnotes": (c) => c.page.source.startsWith("fusion") && c.block.kind === "text" && (c.block.role === "caption" || c.block.role === "footnote"),
  "any route: headings": (c) => c.block.kind === "heading",
};

/** A text segment as dumped, with both engines' confidence in its line when a bench build attached them to the box. */
type DumpedSegment = { kind: string; text: string; box: { pc?: number; ic?: number } };
/** Rules on single lines of the fused pages: Paddle's confidence `pc` (undefined: the line kept Indra's reading or the page was turned), Indra's `ic` (undefined: no Indra line at that place). */
const LINE_RULES: Record<string, (pc: number | undefined, ic: number | undefined, block: Dumped) => boolean> = {
  "fused lines: Paddle < 0.8 and Indra < 0.8 or absent": (pc, ic) => pc !== undefined && pc < 0.8 && (ic === undefined || ic < 0.8),
  "fused lines: Paddle < 0.8 and Indra < 0.8 or absent, outside every region": (pc, ic, b) => pc !== undefined && pc < 0.8 && (ic === undefined || ic < 0.8) && b.debug?.label === "unassigned",
  "fused lines: Paddle < 0.8 and Indra < 0.8 (both read it)": (pc, ic) => pc !== undefined && pc < 0.8 && ic !== undefined && ic < 0.8,
  "fused lines: Paddle < 0.8 and no Indra line": (pc, ic) => pc !== undefined && pc < 0.8 && ic === undefined,
  "fused lines: Paddle < 0.6 and Indra < 0.6 or absent": (pc, ic) => pc !== undefined && pc < 0.6 && (ic === undefined || ic < 0.6),
  "fused lines: Paddle < 0.9 and Indra < 0.9 or absent": (pc, ic) => pc !== undefined && pc < 0.9 && (ic === undefined || ic < 0.9),
  "fused lines: Indra < 0.8, outside every region": (pc, ic, b) => ic !== undefined && ic < 0.8 && b.debug?.label === "unassigned",
};

const bag = (ws: string[]) => {
  const m = new Map<string, number>();
  for (const w of ws) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
};
function f1Of(out: Map<string, number>, ref: Map<string, number>, all: Map<string, number>, refCount: number): number {
  let outCount = 0, hitRef = 0, hitAll = 0;
  for (const [w, c] of out) {
    outCount += c;
    hitRef += Math.min(c, ref.get(w) ?? 0);
    hitAll += Math.min(c, all.get(w) ?? 0);
  }
  const recall = hitRef / refCount, precision = outCount ? hitAll / outCount : 0;
  return recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
}

type Acc = { points: number; even: number; odd: number; up: number; down: number; site: number; changed: string[] };
const acc = new Map<string, Acc>([...Object.keys(RULES), ...Object.keys(LINE_RULES)].filter((r) => !process.env.RULE || r === process.env.RULE).map((r) => [r, { points: 0, even: 0, odd: 0, up: 0, down: 0, site: 0, changed: [] }]));
let pages = 0;

for (const arg of process.argv.slice(2)) {
  const [setFile, dir, weight] = arg.split(":") as [string, string, string | undefined];
  const items = JSON.parse(readFileSync(path.join(import.meta.dir, "data", setFile), "utf8")).samples.items as BenchItem[];
  items.forEach((it, index) => {
    const file = path.join(import.meta.dir, "out", dir, `${cacheKey(it.id)}.blocks.json`);
    if (!existsSync(file) || (process.env.SRC && !it.tags.source.includes(process.env.SRC))) return;
    const page = JSON.parse(readFileSync(file, "utf8")) as PageDump;
    const refWords = words(it.reference);
    if (refWords.length === 0) return;
    const ref = bag(refWords), all = bag([...refWords, ...words(it.reference_extra ?? "")]);
    const out = bag(words(readFileSync(file.replace(".blocks.json", ".md"), "utf8")));
    const base = f1Of(out, ref, all, refWords.length);
    const bodyWords = page.blocks.filter((b) => printed(b) && !isFurniture(b)).reduce((n, b) => n + words(blockText(b)).length, 0);
    pages++;
    for (const [name, a] of acc) {
      const left = new Map(out);
      let dropped = 0;
      const drop = (text: string) => {
        for (const w of words(text)) {
          const k = left.get(w) ?? 0;
          if (k > 0) { left.set(w, k - 1); dropped++; }
        }
      };
      for (const block of page.blocks) {
        if (!printed(block)) continue;
        const lineRule = LINE_RULES[name];
        if (lineRule) {
          if (!page.source.startsWith("fusion") || !("lines" in block)) continue;
          for (const line of block.lines) for (const seg of line.segments as unknown as DumpedSegment[]) if (seg.kind === "text" && lineRule(seg.box.pc, seg.box.ic, block)) drop(seg.text);
          continue;
        }
        const c: Ctx = { page, block, areaShare: ((block.box.x1 - block.box.x0) * (block.box.y1 - block.box.y0)) / (page.width * page.height), top: block.box.y0 / page.height, bottom: block.box.y1 / page.height, bodyWords };
        if (RULES[name]!(c)) drop(blockText(block));
      }
      if (!dropped) continue;
      const d = f1Of(left, ref, all, refWords.length) - base;
      a.points += d; a.site += d * Number(weight ?? 1);
      if (index % 2 === 0) a.even += d; else a.odd += d;
      if (d > 0.005) a.up++;
      if (d < -0.005) a.down++;
      if (Math.abs(d) > 0.05) a.changed.push(`${it.id.slice(0, 40)} ${d > 0 ? "+" : ""}${d.toFixed(2)}`);
    }
  });
}
console.log(`${pages} pages. Page-points if the rule's blocks were not printed (even / odd half), pages up / down, and weighted by the site's page counts:`);
for (const [name, a] of [...acc].sort((x, y) => y[1].points - x[1].points)) {
  console.log(`${a.points.toFixed(2).padStart(7)} (${a.even.toFixed(2)} / ${a.odd.toFixed(2)})  ${String(a.up).padStart(3)} up ${String(a.down).padStart(3)} down  site ${a.site.toFixed(2).padStart(6)}  ${name}`);
  if (process.env.RULE) console.log("   " + a.changed.join(" | "));
}
