// Loads Indra, so it runs with `bun test src/read`. Checks the second reading
// of a sparse text block on the engine itself. The sample page's first
// paragraph is given as a block with one unreadable line in it, which is what
// the detector left of a paragraph on the scan the rule was written for
// (bench/RESULTS.md, "Text blocks with few lines"); the crop's reading must
// bring the paragraph back.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import type { IndraOcrService } from "ppu-indra-ocr";
import { deviceProfile } from "../device/profile.ts";
import { indraBlocks, openIndra } from "../engines/indra.ts";
import { sessionSettings } from "../engines/session.ts";
import type { Block, TextBlock } from "../page/types.ts";
import { rereadSparseBlocks } from "./sparse-block.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));
const textOf = (b: Block) => ("lines" in b ? b.lines.map((l) => l.segments.map((s) => s.text).join(" ")).join(" ") : "");

describe("a text block with few lines", () => {
  let indra: IndraOcrService, page: Canvas, asRead: Block[], paragraph: number;
  beforeAll(async () => {
    indra = await openIndra({ ...sessionSettings(deviceProfile("quick", { gpu: false, workers: 1 })), onSessionFallback: () => {} });
    const img = await loadImage(SAMPLE);
    page = createCanvas(img.width, img.height);
    page.getContext("2d").drawImage(img, 0, 0);
    asRead = indraBlocks(await indra.convert(page as never));
    paragraph = asRead.findIndex((b) => b.kind === "text" && textOf(b).includes("A copper rod 40 cm long"));
  }, 300_000);
  afterAll(() => indra.destroy());

  test("a paragraph with one unreadable line found is read again from its crop", async () => {
    const block = asRead[paragraph] as TextBlock;
    const middle = (block.box.y0 + block.box.y1) / 2;
    const lost: TextBlock = { ...block, lines: [{ segments: [{ kind: "text", text: "oueve", box: { x0: block.box.x0, y0: middle - 10, x1: block.box.x1, y1: middle + 10 } }] }] };
    const out = await rereadSparseBlocks(indra, page, asRead.with(paragraph, lost));
    const reread = out[paragraph] as TextBlock;
    expect(reread.lines.length).toBe(3);
    expect(textOf(reread)).toContain("A copper rod 40 cm long is heated at one end");
    expect(textOf(reread)).toContain("leaves through the cold end at the same rate.");
    // The lines sit where the paragraph is on the page, in page pixels.
    for (const l of reread.lines) {
      expect(l.segments[0]!.box.y0).toBeGreaterThanOrEqual(block.box.y0 - 10);
      expect(l.segments[0]!.box.y1).toBeLessThanOrEqual(block.box.y1 + 10);
      expect(l.segments[0]!.box.x0).toBeLessThan(block.box.x0 + 40);
    }
    expect(out.filter((_, i) => i !== paragraph)).toEqual(asRead.filter((_, i) => i !== paragraph));
  }, 120_000);

  test("a page whose lines were all found keeps its reading", async () => {
    expect((await rereadSparseBlocks(indra, page, asRead)).map(textOf)).toEqual(asRead.map(textOf));
  }, 120_000);
});
