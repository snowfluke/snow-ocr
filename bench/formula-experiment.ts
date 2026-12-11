// Offline test: Paddle with formula reading off, Indra's math in its place.
// A: a display-formula region takes the LaTeX of Indra's lines inside it.
// B: A, and Indra's own inline math also counts toward a "math page".
// Both with recognition routing (Indra's reading when its confidence >= T).
// Usage: PRIMARY=c-combo-nf T=0.97 bun bench/formula-experiment.ts
// (throwaway measurement script)
import path from "node:path";
import { loadImage } from "@napi-rs/canvas";
import { paddleBlocks } from "../src/engines/paddle.ts";
import { indraPlacedLines, medianLineHeight, TINY_PRINT_PX } from "../src/engines/indra.ts";
import { fusePage } from "../src/fusion/fuse-page.ts";
import { partnerLine, type PlacedLine } from "../src/fusion/match-lines.ts";
import { tidyIndraMarkdown, toMarkdown } from "../src/page/markdown.ts";
import type { Block } from "../src/page/types.ts";
import type { Rect } from "../src/fusion/geometry.ts";
import { scorePage } from "./benchmars-score.ts";
import { loadBench, loadCache, pageImage } from "./load-cache.ts";

const T = Number(process.env.T ?? 0.97);
const { items } = await loadBench();
const P = await loadCache(process.env.PRIMARY ?? "c-combo-nf"), I = await loadCache("indra"), I2 = await loadCache("indra_2x");
type L = PlacedLine & { conf: number };
const inside = (r: Rect, b: Rect) => { const cx = (r.x0 + r.x1) / 2, cy = (r.y0 + r.y1) / 2; return cx >= b.x0 && cx <= b.x1 && cy >= b.y0 && cy <= b.y1; };
const PURE_MATH = /^\s*\$+([^$]+)\$+\s*$/;

function route(blocks: Block[], indra: L[]): Block[] {
  return blocks.map((b) => !("lines" in b) ? b : { ...b, lines: b.lines.map((line) => {
    if (line.segments.length !== 1 || line.segments[0].kind !== "text") return line;
    const p = partnerLine(line.segments[0].box, indra) as L | null;
    return !p || p.conf < T || p.text.includes("$") ? line : { segments: [{ ...line.segments[0], text: p.text }] };
  }) } as Block);
}
function displayFromIndra(blocks: Block[], indra: L[]): Block[] {
  return blocks.map((b) => {
    if (b.kind !== "text" || b.role !== "unread-formula") return b;
    const math = indra.filter((l) => inside(l.rect, b.box)).map((l) => PURE_MATH.exec(l.text)?.[1]).filter((m): m is string => !!m);
    return math.length ? { kind: "formula", box: b.box, latex: math.join(" \\\\ ") } : b;
  });
}
const DUMMY: Block = { kind: "formula", box: { x0: -9, y0: -9, x1: -9, y1: -9 }, latex: "" };

const dump: Record<string, Record<string, number>> = {};
for (const variant of ["off", "A", "B"]) {
  dump[variant] = {};
  const sum = { all: 0, even: 0, odd: 0 }, n = { all: 0, even: 0, odd: 0 };
  for (const [i, it] of items.entries()) {
    const ind = I.get(it.id)!.result;
    let md: string;
    if (medianLineHeight(ind) < TINY_PRINT_PX) md = tidyIndraMarkdown(I2.get(it.id)!.result.markdown ?? "");
    else {
      const img = await loadImage(pageImage(it.input.src));
      const paddle = P.get(it.id)!.result;
      const placed = indraPlacedLines(ind);
      const indra: L[] = placed.map((p, k) => ({ ...p, conf: ind.lines[k].conf }));
      const rotated = paddle.rotation !== 0;
      let blocks = paddleBlocks(paddle, img.width, img.height);
      if (!rotated) blocks = route(blocks, indra);
      if (variant !== "off" && !rotated) blocks = displayFromIndra(blocks, indra);
      // B: Indra's inline math lines count toward a math page (two dummy formulas, removed before rendering).
      const indraMath = indra.filter((l) => l.text.includes("$")).length;
      if (variant === "B" && !rotated && indraMath >= 2) blocks = [DUMMY, DUMMY, ...blocks];
      md = toMarkdown(fusePage({ blocks, rotated, indra, paddleConfidence: new Map() }).filter((b) => b !== DUMMY && !(b.kind === "formula" && b.latex === "")));
    }
    const s = scorePage(md, it.reference, it.reference_extra);
    if (!s) continue;
    dump[variant][it.id] = s.f1;
    for (const k of ["all", i % 2 ? "odd" : "even"] as const) { sum[k] += s.f1; n[k]++; }
  }
  console.log(`${variant.padEnd(4)} T ${T}  F1 ${(sum.all / n.all).toFixed(4)} even ${(sum.even / n.even).toFixed(4)} odd ${(sum.odd / n.odd).toFixed(4)}`);
}
if (process.env.DUMP) await Bun.write(process.env.DUMP, JSON.stringify(dump));
