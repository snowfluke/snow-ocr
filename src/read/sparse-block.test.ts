import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import type { Page as IndraPage } from "ppu-indra-ocr";
import type { Rect } from "../fusion/geometry.ts";
import type { Block, Line, TextBlock, TextRole } from "../page/types.ts";
import { rereadLines, rereadSparseBlocks, sparseTextBlocks, type CropLine } from "./sparse-block.ts";

const line = (x0: number, y0: number, x1: number, y1: number, text = "words on a line"): Line => ({ segments: [{ kind: "text", text, box: { x0, y0, x1, y1 } }] });
const textBlock = (box: Rect, lines: Line[], role: TextRole = "paragraph"): TextBlock => ({ kind: "text", box, role, lines });
/** `n` lines 20 px tall, 30 px apart, from `top` down. */
const stack = (n: number, top: number, x0 = 100, x1 = 900) => Array.from({ length: n }, (_, i) => line(x0, top + i * 30, x1, top + i * 30 + 20));
const textOf = (lines: readonly Line[]) => lines.map((l) => l.segments.map((s) => s.text).join(" "));

/** A full paragraph at the top of the page, so the page's median line is 20 px tall. */
const BODY = textBlock({ x0: 100, y0: 40, x1: 900, y1: 250 }, stack(7, 40));
/** A paragraph box 210 px tall where the detector found one line of seven. */
const HOLE: Rect = { x0: 100, y0: 300, x1: 900, y1: 510 };
const oneLineFound = textBlock(HOLE, [line(100, 390, 900, 410, "oueve")]);

describe("sparseTextBlocks", () => {
  test("a paragraph seven lines tall with one line found is sparse", () => {
    expect(sparseTextBlocks([BODY, oneLineFound])).toEqual([oneLineFound]);
  });
  test("a paragraph whose lines fill it is not", () => {
    expect(sparseTextBlocks([BODY, textBlock(HOLE, stack(7, 300))])).toEqual([]);
  });
  test("a block under three line heights tall is not checked", () => {
    const short = textBlock({ x0: 100, y0: 300, x1: 900, y1: 350 }, [line(100, 300, 900, 320)]);
    expect(sparseTextBlocks([BODY, short])).toEqual([]);
  });
  test("lines that another block prints inside the box count as found", () => {
    const overlapping = textBlock({ x0: 100, y0: 300, x1: 900, y1: 510 }, stack(6, 300), "list");
    expect(sparseTextBlocks([BODY, oneLineFound, overlapping])).toEqual([]);
  });
  test("a table inside the box counts as found", () => {
    const table: Block = { kind: "table", box: { x0: 120, y0: 310, x1: 880, y1: 500 }, html: "<table></table>" };
    expect(sparseTextBlocks([BODY, oneLineFound, table])).toEqual([]);
  });
  test("a header and an unread formula are left as they are", () => {
    const header = textBlock(HOLE, [line(100, 390, 900, 410)], "furniture");
    const formula = textBlock({ x0: 100, y0: 600, x1: 900, y1: 810 }, [line(100, 690, 900, 710)], "unread-formula");
    expect(sparseTextBlocks([BODY, header, formula])).toEqual([]);
  });
  test("a page without lines has no sparse block", () => {
    expect(sparseTextBlocks([textBlock(HOLE, [])])).toEqual([]);
  });
});

/** Seven lines Indra reads in the crop, already placed on the page. */
const sevenSure: CropLine[] = Array.from({ length: 7 }, (_, i) => ({ rect: { x0: 100, y0: 300 + i * 30, x1: 900, y1: 320 + i * 30 }, text: `line ${i + 1} of the paragraph`, conf: 0.97 }));

describe("rereadLines", () => {
  test("seven sure lines replace the one line the block had", () => {
    const lines = rereadLines(oneLineFound, [], sevenSure);
    expect(lines && textOf(lines)).toEqual(["line 1 of the paragraph", "line 2 of the paragraph", "line 3 of the paragraph", "line 4 of the paragraph", "line 5 of the paragraph", "line 6 of the paragraph", "line 7 of the paragraph"]);
  });
  test("one sure line is not enough: a signature gives one word and scribbles", () => {
    const scribbles: CropLine[] = [{ rect: { x0: 100, y0: 300, x1: 900, y1: 320 }, text: "ATTEST: the undersigned clerk", conf: 1 }, { rect: { x0: 100, y0: 330, x1: 900, y1: 350 }, text: "Nine lolatotis eley", conf: 0.72 }];
    expect(rereadLines(textBlock(HOLE, []), [], scribbles)).toBeNull();
  });
  test("a second reading with under twice the letters is not taken", () => {
    // The block has 2 lines of 30 letters; the crop reads 3 sure lines of 30: 90 < 2 x 60.
    const had = textBlock(HOLE, [line(100, 300, 900, 320, "a".repeat(30)), line(100, 330, 900, 350, "b".repeat(30))]);
    const crop: CropLine[] = [0, 1, 2].map((i) => ({ rect: { x0: 100, y0: 300 + i * 30, x1: 900, y1: 320 + i * 30 }, text: "c".repeat(30), conf: 0.95 }));
    expect(rereadLines(had, [], crop)).toBeNull();
  });
  test("two sure lines of a few letters are not taken", () => {
    const crop: CropLine[] = [{ rect: { x0: 100, y0: 300, x1: 200, y1: 320 }, text: "beit", conf: 0.94 }, { rect: { x0: 100, y0: 330, x1: 200, y1: 350 }, text: "itet?", conf: 0.93 }];
    expect(rereadLines(textBlock(HOLE, []), [], crop)).toBeNull();
  });
  test("a line that another block already prints is not printed again", () => {
    // The caption block next door prints the line at y 300 to 320.
    const lines = rereadLines(oneLineFound, [{ x0: 100, y0: 298, x1: 900, y1: 322 }], sevenSure);
    expect(lines && textOf(lines)).toEqual(["line 2 of the paragraph", "line 3 of the paragraph", "line 4 of the paragraph", "line 5 of the paragraph", "line 6 of the paragraph", "line 7 of the paragraph"]);
  });
  test("a line read below half confidence is left out of a reading that is taken", () => {
    const withNoise: CropLine[] = [...sevenSure, { rect: { x0: 100, y0: 515, x1: 300, y1: 535 }, text: "f", conf: 0.38 }, { rect: { x0: 100, y0: 545, x1: 300, y1: 565 }, text: "nsh Theological Quarterly", conf: 0.87 }];
    const lines = rereadLines(oneLineFound, [], withNoise);
    expect(lines && textOf(lines).slice(7)).toEqual(["nsh Theological Quarterly"]);
  });
  test("inline math in a line stays math", () => {
    const crop = sevenSure.map((l, i) => (i === 0 ? { ...l, text: "the sum $a + b$ holds for every pair" } : l));
    const lines = rereadLines(oneLineFound, [], crop);
    expect(lines && lines[0]!.segments.map((s) => `${s.kind}:${s.text}`)).toEqual(["text:the sum", "math:a + b", "text:holds for every pair"]);
  });
});

/** Indra's reading of a crop: `lines` as `[x0, y0, x1, y1]` boxes in the crop's pixels. */
const indraPage = (lines: { box: [number, number, number, number]; text: string; conf: number }[], rotation = 0): IndraPage => ({ lines, text: lines.map((l) => l.text).join("\n"), markdown: null, blocks: [], source: "ocr", note: "", rotation, skew: 0, vertical: false, timings: {} });

describe("rereadSparseBlocks", () => {
  const page = createCanvas(1000, 1400);
  /** Seven lines as Indra reports them on the crop of HOLE: the crop starts 10 px left of and above the block. */
  const inCrop = indraPage(sevenSure.map((l) => ({ box: [l.rect.x0 - 90, l.rect.y0 - 290, l.rect.x1 - 90, l.rect.y1 - 290], text: l.text, conf: l.conf })));

  test("the block's lines come from a second reading of its crop, placed on the page", async () => {
    const crops: [number, number][] = [];
    const reader = { convert: async (crop: { width: number; height: number }) => (crops.push([crop.width, crop.height]), inCrop) };
    const out = await rereadSparseBlocks(reader as never, page, [BODY, oneLineFound]);
    // The block is 800 x 210 px; the crop adds 10 px on each side.
    expect(crops).toEqual([[820, 230]]);
    expect(out[0]).toBe(BODY);
    const reread = out[1] as TextBlock;
    expect(reread.box).toEqual(HOLE);
    expect(reread.role).toBe("paragraph");
    expect(reread.lines.length).toBe(7);
    expect(reread.lines[0]!.segments[0]!.box).toEqual({ x0: 100, y0: 300, x1: 900, y1: 320 });
    expect(reread.lines[6]!.segments[0]!.text).toBe("line 7 of the paragraph");
  });
  test("two sparse blocks over the same lines print them once", async () => {
    // The layout drew two boxes on the paragraph; one holds the line that was found, the other none.
    const empty = textBlock(HOLE, [], "other");
    const reader = { convert: async () => inCrop };
    const out = await rereadSparseBlocks(reader as never, page, [BODY, oneLineFound, empty]);
    expect(textOf((out[1] as TextBlock).lines).length).toBe(7);
    expect(out[2]).toBe(empty);
  });
  test("a page without a sparse block is not read again", async () => {
    const reader = { convert: async () => { throw new Error("no crop should be read"); } };
    const blocks = [BODY, textBlock(HOLE, stack(7, 300))];
    expect(await rereadSparseBlocks(reader as never, page, blocks)).toEqual(blocks);
  });
  test("a crop Indra reads as turned keeps the block as it was", async () => {
    const reader = { convert: async () => indraPage(inCrop.lines as never, 90) };
    expect(await rereadSparseBlocks(reader as never, page, [BODY, oneLineFound])).toEqual([BODY, oneLineFound]);
  });
  test("a crop at the page's edge stays inside the page", async () => {
    const crops: [number, number][] = [];
    const reader = { convert: async (crop: { width: number; height: number }) => (crops.push([crop.width, crop.height]), indraPage([])) };
    const atEdge = textBlock({ x0: 0, y0: 1200, x1: 1000, y1: 1400 }, [line(0, 1290, 1000, 1310, "oueve")]);
    await rereadSparseBlocks(reader as never, page, [BODY, atEdge]);
    expect(crops).toEqual([[1000, 210]]);
  });
});
