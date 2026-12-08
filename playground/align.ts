// Pairs the preview's top-level elements with the blocks snow-ocr found, so
// pointing at one lights the other. Both are in reading order, so a pair is
// searched for only ahead of the last one. Text is compared as word sets;
// math is compared by kind, because KaTeX's output is not the LaTeX source.
import type { BlockView } from "./messages.ts";

/** Share of words two texts must have in common to be one block. */
const SAME_BLOCK = 0.5;
/** Share of a following block's own words the element must hold for the block to join it. */
const HELD_BLOCK = 0.8;
/** How many blocks ahead of the last pair a match is searched for. */
const LOOKAHEAD = 6;
const WORD = /[\p{L}\p{N}]+/gu;

const words = (s: string) => new Set((s.toLowerCase().match(WORD) ?? []).filter((w) => w.length > 1));

/** The element's text with a space between its text pieces: a table's textContent runs its cells together. */
function textOf(el: Element): string {
  const parts: string[] = [];
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) parts.push(n.nodeValue ?? "");
  return parts.join(" ");
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  return shared / Math.min(a.size, b.size);
}

/** Share of `block`'s words that `element` holds. */
function held(element: Set<string>, block: Set<string>): number {
  if (!block.size) return 0;
  let shared = 0;
  for (const w of block) if (element.has(w)) shared++;
  return shared / block.size;
}

/**
 * For each element, the indexes of its blocks: none, one, or several in a row
 * when one element holds them, as a Markdown list holds one block per item.
 */
export function alignBlocks(elements: readonly Element[], blocks: readonly BlockView[]): number[][] {
  const blockWords = blocks.map((b) => words(b.text));
  let next = 0;
  return elements.map((el) => {
    const isMath = el.querySelector(".katex-display") !== null && el.children.length === 1;
    const own = words(textOf(el));
    for (let i = next; i < Math.min(blocks.length, next + LOOKAHEAD); i++) {
      // Left-out blocks have no Markdown, so no element pairs with them.
      if (blocks[i]!.leftOut) continue;
      const found = isMath ? blocks[i]!.kind === "formula" : blocks[i]!.kind !== "formula" && overlap(own, blockWords[i]!) >= SAME_BLOCK;
      if (!found) continue;
      const paired = [i];
      // The following blocks whose words this element also holds belong to it too.
      for (let j = i + 1; j < blocks.length && !isMath; j++) {
        if (blocks[j]!.leftOut) continue;
        if (blocks[j]!.kind === "formula" || held(own, blockWords[j]!) < HELD_BLOCK) break;
        paired.push(j);
      }
      next = paired.at(-1)! + 1;
      return paired;
    }
    return [];
  });
}
