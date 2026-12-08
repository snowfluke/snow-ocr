// Pairs the preview's top-level elements with the blocks snow-ocr found, so
// pointing at one lights the other. Both are in reading order, so a pair is
// searched for only ahead of the last one. Text is compared as word sets;
// math is compared by kind, because KaTeX's output is not the LaTeX source.
import type { BlockView } from "./messages.ts";

/** Share of words two texts must have in common to be one block. */
const SAME_BLOCK = 0.5;
/** How many blocks ahead of the last pair a match is searched for. */
const LOOKAHEAD = 6;
const WORD = /[\p{L}\p{N}]+/gu;

const words = (s: string) => new Set((s.toLowerCase().match(WORD) ?? []).filter((w) => w.length > 1));

function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
}

/** For each element, the index of its block, or -1 when none matches. */
export function alignBlocks(elements: readonly Element[], blocks: readonly BlockView[]): number[] {
  const blockWords = blocks.map((b) => words(b.text));
  let next = 0;
  return elements.map((el) => {
    const isMath = el.querySelector(".katex-display") !== null && (el.textContent ?? "").length > 0 && el.children.length === 1;
    const own = words(el.textContent ?? "");
    for (let i = next; i < Math.min(blocks.length, next + LOOKAHEAD); i++) {
      const found = isMath ? blocks[i]!.kind === "formula" : blocks[i]!.kind !== "formula" && overlap(own, blockWords[i]!) >= SAME_BLOCK;
      if (found) {
        next = i + 1;
        return i;
      }
    }
    return -1;
  });
}
