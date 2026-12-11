// Offline test of recognition routing: a Paddle line takes Indra's reading
// when Indra's paired line has confidence >= t, so Paddle's recognizer would
// only read the rest. Reports the score and the share of lines left to Paddle.
// Usage: bun bench/route-experiment.ts [PRIMARY=c-combo] [OCRIA_MIN=0.9]
// OCRIA_MIN adds a second tier: a line Indra is unsure of takes OCRia's
// reading (bench/cache/ocria_rec) when OCRia's confidence is at least that.
// (throwaway measurement script)
import path from "node:path";
import { loadImage } from "@napi-rs/canvas";
import { paddleBlocks } from "../src/engines/paddle.ts";
import { indraPlacedLines, medianLineHeight, TINY_PRINT_PX } from "../src/engines/indra.ts";
import { fusePage } from "../src/fusion/fuse-page.ts";
import { partnerLine, type PlacedLine } from "../src/fusion/match-lines.ts";
import { tidyIndraMarkdown, toMarkdown } from "../src/page/markdown.ts";
import type { Block } from "../src/page/types.ts";
import { scorePage } from "./benchmars-score.ts";
import { loadBench, loadCache, pageImage } from "./load-cache.ts";

const { items } = await loadBench();
const P = await loadCache(process.env.PRIMARY ?? "c-combo"), I = await loadCache("indra"), I2 = await loadCache("indra_2x");
const OCRIA_MIN = process.env.OCRIA_MIN ? Number(process.env.OCRIA_MIN) : null;
const O = OCRIA_MIN === null ? null : await loadCache("ocria_rec");
type Pre = { i: number; it: (typeof items)[number]; blocks?: Block[]; rotated?: boolean; indra?: (PlacedLine & { conf: number })[]; ocria?: PlacedLine[]; md?: string };
const pre: Pre[] = [];
for (const [i, it] of items.entries()) {
  const indra = I.get(it.id)!.result;
  if (medianLineHeight(indra) < TINY_PRINT_PX) { pre.push({ i, it, md: tidyIndraMarkdown(I2.get(it.id)!.result.markdown ?? "") }); continue; }
  const img = await loadImage(pageImage(it.input.src));
  const paddle = P.get(it.id)!.result;
  const placed = indraPlacedLines(indra);
  const conf = indra.rotation !== 0 || indra.vertical ? [] : indra.lines.map((l: { conf: number }) => l.conf);
  const ocria = O?.get(it.id)?.result?.lines?.map((l: { bbox: number[]; text: string; confidence: number }) => ({ rect: { x0: l.bbox[0], y0: l.bbox[1], x1: l.bbox[2], y1: l.bbox[3] }, text: l.text, conf: l.confidence })) ?? [];
  pre.push({ i, it, blocks: paddleBlocks(paddle, img.width, img.height), rotated: paddle.rotation !== 0, indra: placed.map((p, k) => ({ ...p, conf: conf[k] })), ocria });
}

function route(blocks: Block[], indra: (PlacedLine & { conf: number })[], t: number, count: { all: number; paddle: number }, ocria: PlacedLine[] = []): Block[] {
  return blocks.map((b) => !("lines" in b) ? b : {
    ...b,
    lines: b.lines.map((line) => {
      const text = line.segments.filter((s) => s.kind === "text");
      count.all += text.length;
      if (line.segments.length !== 1 || text.length !== 1) { count.paddle += text.length; return line; }
      const p = partnerLine(text[0].box, indra) as (PlacedLine & { conf: number }) | null;
      if (!p || p.conf < t || p.text.includes("$")) {
        const o = OCRIA_MIN === null || (p && p.text.includes("$")) ? null : partnerLine(text[0].box, ocria);
        if (o && o.conf >= OCRIA_MIN!) return { segments: [{ ...text[0], text: o.text }] };
        count.paddle++;
        return line;
      }
      return { segments: [{ ...text[0], text: p.text }] };
    }),
  } as Block);
}

for (const t of [Infinity, 0.999, 0.995, 0.99, 0.98, 0.97, 0.95, 0.9, 0]) {
  const sum = { all: 0, even: 0, odd: 0 }, n = { all: 0, even: 0, odd: 0 }, count = { all: 0, paddle: 0 };
  for (const p of pre) {
    let md = p.md;
    if (md === undefined) {
      const blocks = p.rotated || t === Infinity ? p.blocks! : route(p.blocks!, p.indra!, t, count, p.ocria);
      if (p.rotated || t === Infinity) for (const b of p.blocks!) if ("lines" in b) for (const l of b.lines) { const k = l.segments.filter((s) => s.kind === "text").length; count.all += k; count.paddle += k; }
      md = toMarkdown(fusePage({ blocks, rotated: p.rotated!, indra: p.indra!, paddleConfidence: new Map() }));
    }
    const s = scorePage(md, p.it.reference, p.it.reference_extra);
    if (!s) continue;
    for (const k of ["all", p.i % 2 ? "odd" : "even"] as const) { sum[k] += s.f1; n[k]++; }
  }
  console.log(`t ${String(t).padEnd(8)} lines read by Paddle ${(100 * count.paddle / count.all).toFixed(1).padStart(5)}%  F1 ${(sum.all / n.all).toFixed(4)} even ${(sum.even / n.even).toFixed(4)} odd ${(sum.odd / n.odd).toFixed(4)}`);
}
