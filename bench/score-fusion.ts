// Scores the SDK's own fusion code (src/) on the cached engine results, so a
// change to a fusion rule is measured without re-running OCR.
// Usage: bun bench/score-fusion.ts [SPLIT=even|odd] [DUMP=file.json] [MD_DIR=folder] [PRIMARY=cache-name] [ONLY=cache-name]
// PRIMARY reads Paddle-pipeline results from another cache (bench/run-composed.ts);
// ONLY scores just the pages that cache has, to compare a partial run.
// PRIMARY_MATH=1 splits `$...$` in the primary's text (for Indra's recognizer).
import path from "node:path";
import { loadImage } from "@napi-rs/canvas";
import { paddleBlocks } from "../src/engines/paddle.ts";
import { indraPlacedLines, medianLineHeight, TINY_PRINT_PX } from "../src/engines/indra.ts";
import { fusePage } from "../src/fusion/fuse-page.ts";
import { tidyIndraMarkdown, toMarkdown } from "../src/page/markdown.ts";
import { splitInlineMath } from "../src/page/segments.ts";
import type { Block } from "../src/page/types.ts";
import { scorePage } from "./benchmars-score.ts";
import { cacheKey, loadBench, loadCache, pageImage } from "./load-cache.ts";

const { items: all } = await loadBench();
const split = process.env.SPLIT;
// The default is the shipped Paddle configuration (Indra's detector, no line
// orientation), saved by `bun bench/run-composed.ts c-combo`.
const P = await loadCache(process.env.PRIMARY ?? "c-combo"), I = await loadCache("indra"), I2 = await loadCache("indra_2x");
const only = process.env.ONLY ? await loadCache(process.env.ONLY) : null;
const items = all.filter((it, i) => (!split || (split === "even") === (i % 2 === 0)) && (!only || only.has(it.id)));
// A primary read by Indra's recognizer carries inline math as `$...$` inside
// its text; split it the way the Indra adapter does. A leftover unpaired `$`
// is dropped, as the fusion's inline-math rule refuses such readings.
const primaryMath = (b: Block[]) => (process.env.PRIMARY_MATH ? splitPrimaryMath(b) : b);
function splitPrimaryMath(blocks: Block[]): Block[] {
  return blocks.map((b) => !("lines" in b) ? b : { ...b, lines: b.lines.map((l) => ({
    segments: l.segments.flatMap((sg) => sg.kind !== "text" || !sg.text.includes("$") ? [sg]
      : splitInlineMath(sg.text, sg.box).map((x) => (x.kind === "text" ? { ...x, text: x.text.replaceAll("$", "") } : x))),
  })) } as Block);
}

const perPage: Record<string, number> = {};
let n = 0, f = 0, r = 0, p = 0, u = 0, ut = 0;
const bySource = new Map<string, { n: number; f: number; u: number }>();
for (const it of items) {
  const img = await loadImage(pageImage(it.input.src));
  const indra = I.get(it.id)!.result;
  let md: string;
  if (medianLineHeight(indra) < TINY_PRINT_PX) md = tidyIndraMarkdown(I2.get(it.id)!.result.markdown ?? "");
  else {
    const paddle = P.get(it.id)!.result;
    const blocks = fusePage({ blocks: primaryMath(paddleBlocks(paddle, img.width, img.height)), rotated: paddle.rotation !== 0, indra: indraPlacedLines(indra), paddleConfidence: new Map() });
    // The cached Paddle run read every line itself, not only the lines Indra was unsure of, so the confidence floor is not modelled here.
    md = toMarkdown(blocks);
  }
  if (process.env.MD_DIR) await Bun.write(path.join(process.env.MD_DIR, `${cacheKey(it.id)}.md`), md);
  const s = scorePage(md, it.reference, it.reference_extra);
  if (!s) continue;
  if (process.env.DUMP) perPage[it.id] = s.f1;
  const us = scorePage(it.outputs.unlimited_sglang.text, it.reference, it.reference_extra)!;
  const ut1 = it.outputs.unlimited.metrics?.word_f1 == null ? 0 : scorePage(it.outputs.unlimited.text, it.reference, it.reference_extra)!.f1;
  n++; f += s.f1; r += s.recall; p += s.precision; u += us.f1; ut += ut1;
  const b = bySource.get(it.tags.source) ?? { n: 0, f: 0, u: 0 };
  b.n++; b.f += s.f1; b.u += us.f1; bySource.set(it.tags.source, b);
}
console.log(`snow-ocr fusion  pages ${n} F1 ${(f / n).toFixed(4)} R ${(r / n).toFixed(4)} P ${(p / n).toFixed(4)}`);
console.log(`Unlimited-OCR-2  SGLang ${(u / n).toFixed(4)}  Transformers ${(ut / n).toFixed(4)}`);
for (const [k, v] of bySource) console.log(`  ${k.padEnd(16)} n ${String(v.n).padStart(2)} ours ${(v.f / v.n).toFixed(4)} SGLang ${(v.u / v.n).toFixed(4)}`);
if (process.env.DUMP) await Bun.write(process.env.DUMP, JSON.stringify(perPage));
