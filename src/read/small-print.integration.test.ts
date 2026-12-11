// Loads the document engines, so it runs with `bun test src/read`. Checks the
// small-print route: a page whose print is under TINY_PRINT_PX is fused at
// twice its size, and its blocks come back in the page's own pixels.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { deviceProfile } from "../device/profile.ts";
import { medianLineHeight, TINY_PRINT_PX } from "../engines/indra.ts";
import { sessionSettings } from "../engines/session.ts";
import type { Page } from "../page/types.ts";
import { closeEngines, openEngines, readPage, type Engines } from "./page-reader.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));
/** The sample page drawn at this share of its size has print under TINY_PRINT_PX. */
const SMALL = 0.4;

describe("small print", () => {
  let engines: Engines, canvas: Canvas, page: Page, lineHeight: number;
  beforeAll(async () => {
    engines = await openEngines("document", { ...sessionSettings(deviceProfile("document", { gpu: false, workers: 1 })), onSessionFallback: () => {} }, null);
    const img = await loadImage(SAMPLE);
    canvas = createCanvas(Math.round(img.width * SMALL), Math.round(img.height * SMALL));
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    lineHeight = medianLineHeight(await engines.indra.convert(canvas as never));
    page = await readPage(engines, canvas);
  }, 300_000);
  afterAll(() => closeEngines(engines));

  test("the page has print under the small-print limit", () => {
    expect(lineHeight).toBeLessThan(TINY_PRINT_PX);
  });
  test("is fused at twice the size and read in full", () => {
    expect(page.source).toBe("fusion-upscaled");
    expect(page.markdown).toContain("Heat Flow in a Thin Rod");
    expect(page.markdown).toContain("Aluminium");
  });
  test("returns boxes in the page's own pixels", () => {
    expect(page.width).toBe(canvas.width);
    for (const b of page.blocks) {
      expect(b.box.x1).toBeLessThanOrEqual(canvas.width + 1);
      expect(b.box.y1).toBeLessThanOrEqual(canvas.height + 1);
    }
  });
});
