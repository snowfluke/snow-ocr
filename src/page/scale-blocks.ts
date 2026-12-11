// Moves blocks read on an enlarged copy of a page back to the page's own pixels.
import type { Rect } from "../fusion/geometry.ts";
import type { Block, Line } from "./types.ts";

const scaledRect = (r: Rect, f: number): Rect => ({ x0: r.x0 * f, y0: r.y0 * f, x1: r.x1 * f, y1: r.y1 * f });
const scaledLine = (l: Line, f: number): Line => ({ ...l, segments: l.segments.map((s) => ({ ...s, box: scaledRect(s.box, f) })) });

/** Every box of `blocks` multiplied by `factor`; text, tables and formulas are unchanged. */
export function scaledBlocks(blocks: readonly Block[], factor: number): Block[] {
  return blocks.map((b) => {
    const box = scaledRect(b.box, factor);
    switch (b.kind) {
      case "heading":
      case "text":
      case "figure":
        return { ...b, box, lines: b.lines.map((l) => scaledLine(l, factor)) };
      case "table":
      case "formula":
      case "code":
        return { ...b, box };
    }
  });
}
