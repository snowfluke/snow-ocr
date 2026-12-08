// Loads ArbDR's three models (about 96 MB, cached in ~/.cache/snow-ocr), so it
// runs with `bun test src/read`. Checks the port in src/engines/arbdr.ts
// against ArbDR's own Python engine on the sample page, and that a flat page
// is not flattened.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { bendOf, closeArbdr, openArbdr, type Arbdr, type Bend } from "../engines/arbdr.ts";
import { shouldFlatten } from "./page-curl.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));
/** The sample page's bend from ArbDR v1.0.0's Python engine (deploy/infer_onnx.py stages 1 and 2, ONNX Runtime 1.32 CPU). */
const PYTHON_BEND = 1.223;

describe("ArbDR on the sample page", () => {
  // Set up in beforeAll, not in the describe body: Bun does not count an error
  // thrown in an async describe body as a failure.
  let arbdr: Arbdr, canvas: Canvas, bend: Bend;
  beforeAll(async () => {
    arbdr = await openArbdr({ executionProviders: ["cpu"], intraOpNumThreads: 4, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" } } }, onSessionFallback: () => {} }, null);
    const img = await loadImage(SAMPLE);
    canvas = createCanvas(img.width, img.height);
    canvas.getContext("2d").drawImage(img, 0, 0);
    bend = await bendOf(canvas, arbdr);
  });
  afterAll(() => closeArbdr(arbdr));

  test("measures the bend ArbDR's own engine measures", () => {
    expect(bend.degrees).toBeCloseTo(PYTHON_BEND, 2);
  });
  test("leaves the flat page alone", () => {
    expect(shouldFlatten(bend)).toBe(false);
  });
  test("flattens to a page of the same size", async () => {
    const flat = await bend.flatten();
    expect([flat.width, flat.height]).toEqual([canvas.width, canvas.height]);
  });
});
