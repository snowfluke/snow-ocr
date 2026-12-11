import { expect, test } from "bun:test";
import { scaledBlocks } from "./scale-blocks.ts";
import type { Block } from "./types.ts";

test("halves every box of every block kind and keeps the text", () => {
  const r = { x0: 10, y0: 20, x1: 30, y1: 40 };
  const half = { x0: 5, y0: 10, x1: 15, y1: 20 };
  const line = { segments: [{ kind: "text" as const, text: "Torque", box: r }] };
  const blocks: Block[] = [
    { kind: "heading", box: r, level: 2, lines: [line] },
    { kind: "text", box: r, role: "paragraph", lines: [line] },
    { kind: "figure", box: r, lines: [line], textIsContent: false },
    { kind: "table", box: r, html: "<table></table>" },
    { kind: "formula", box: r, latex: "x^2" },
    { kind: "code", box: r, code: "x = 1" },
  ];
  const out = scaledBlocks(blocks, 1 / 2);
  for (const b of out) expect(b.box).toEqual(half);
  for (const b of out) if ("lines" in b) expect(b.lines[0]!.segments[0]).toEqual({ kind: "text", text: "Torque", box: half });
  expect(out[3]).toMatchObject({ html: "<table></table>" });
  expect(blocks[0]!.box).toEqual(r);
});
