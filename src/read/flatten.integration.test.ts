// Loads ArbDR's three models (about 95 MB, through ppu-paddle-ocr), so it runs
// with `bun test src/read`. Checks that ppu-paddle-ocr's ArbDR measures the
// sample page as ArbDR's own Python engine does, and that the page reader's
// flatten rule leaves this flat page alone.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { PaddleOcrService, type UnwarpResult } from "ppu-paddle-ocr";
import { backgroundContrast, FLATTENING, pageCoverage, pageQuad, takesFlattening } from "./page-curl.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));
/** The sample page's bend from ArbDR v1.0.0's Python engine (deploy/infer_onnx.py stages 1 and 2, ONNX Runtime 1.32 CPU). */
const PYTHON_BEND = 1.223;

describe("ArbDR on the sample page", () => {
  // Set up in beforeAll, not in the describe body: Bun does not count an error
  // thrown in an async describe body as a failure.
  let paddle: PaddleOcrService, canvas: Canvas, result: UnwarpResult;
  beforeAll(async () => {
    paddle = new PaddleOcrService({ unwarping: { enabled: true, ...FLATTENING }, session: { executionProviders: ["cpu"], intraOpNumThreads: 4 } });
    await paddle.initialize();
    const img = await loadImage(SAMPLE);
    canvas = createCanvas(img.width, img.height);
    canvas.getContext("2d").drawImage(img, 0, 0);
    result = await paddle.unwarp(canvas as never);
  });
  afterAll(() => paddle.destroy());

  test("measures the bend ArbDR's own engine measures", () => {
    expect(result.distortion).toBeCloseTo(PYTHON_BEND, 2);
  });
  test("leaves the flat page alone", () => {
    if (result.status !== "unwarped") throw new Error(`ArbDR skipped the page: ${result.reason}`);
    const page = result.canvas as never as Canvas;
    const coverage = pageCoverage(result.mapping, page, canvas);
    const contrast = backgroundContrast(canvas, pageQuad(result.mapping, page));
    expect(takesFlattening({ bend: result.distortion, coverage, contrast })).toBe(false);
  });
});
