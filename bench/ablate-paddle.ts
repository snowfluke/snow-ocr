// Ablation: re-render cached Paddle document pages with block kinds removed,
// to measure which kinds cost precision. Imports Paddle's internal renderer by
// file path; that is acceptable here, because bench code is not shipped.
import { blocksToMarkdown } from "../node_modules/ppu-paddle-ocr/core/document/markdown.js";
import { loadBench, loadCache } from "./load-cache.ts";
import { scorePage } from "./benchmars-score.ts";

const { items } = await loadBench();
const P = await loadCache(process.argv[2] ?? "paddle_small_doc");
type Rule = [string, (b: any) => boolean];
const rules: Rule[] = [
  ["as published (markdown)", () => true],
  ["re-rendered, all blocks", () => true],
  ["drop figure", (b) => b.type !== "figure"],
  ["drop figure + unread display_formula", (b) => b.type !== "figure" && !(b.label === "display_formula" && b.type !== "formula")],
  ["drop unread display_formula", (b) => !(b.label === "display_formula" && b.type !== "formula")],
  ["  + drop chart", (b) => !(b.label === "display_formula" && b.type !== "formula") && b.label !== "chart"],
  ["  + drop image", (b) => !(b.label === "display_formula" && b.type !== "formula") && b.label !== "image"],
  ["  + drop chart, image if <50% words in dict", (b) => !(b.label === "display_formula" && b.type !== "formula") && !(b.type === "figure" && lexical(b.text) < 0.5)],
];
// Share of an item's word tokens that look like prose words (3+ letters); chart
// tick labels and UI chrome score low.
function lexical(t: string): number {
  const ws = t.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!ws.length) return 0;
  return ws.filter((w) => /^\p{L}{3,}$/u.test(w)).length / ws.length;
}
for (const [name, keep] of rules) {
  let n = 0, f = 0, r = 0, p = 0;
  for (const it of items) {
    const c = P.get(it.id);
    if (!c?.result) continue;
    const md = name.startsWith("as published") ? c.result.markdown : blocksToMarkdown(c.result.blocks.filter(keep));
    const s = scorePage(md, it.reference, it.reference_extra);
    if (!s) continue;
    n++; f += s.f1; r += s.recall; p += s.precision;
  }
  console.log(`${name.padEnd(40)} pages ${n} F1 ${(f / n).toFixed(4)} R ${(r / n).toFixed(4)} P ${(p / n).toFixed(4)}`);
}
