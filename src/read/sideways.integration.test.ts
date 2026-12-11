// Loads Indra, so it runs with `bun test src/read`. Checks the sideways rule
// on the detector itself: a page lying a quarter turn shows text lines once
// turned, and an upright page turned a quarter shows none.
// (Indra's own orientation model turns the sample page when it lies sideways,
// so the rule is given a reading without lines, as Indra gave for the
// DocParsingBench page that the rule was written for.)
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import { deviceProfile } from "../device/profile.ts";
import { openIndra, uprightQuarter } from "../engines/indra.ts";
import { sessionSettings } from "../engines/session.ts";
import { turnedIfSideways } from "./sideways.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));
/** What Indra returns for a page where it finds no line and no turn. */
const NO_LINES = { rotation: 0, vertical: false, lines: [] } as unknown as IndraPage;

describe("sideways print", () => {
  let indra: IndraOcrService, upright: Canvas;
  beforeAll(async () => {
    indra = await openIndra({ ...sessionSettings(deviceProfile("quick", { gpu: false, workers: 1 })), onSessionFallback: () => {} });
    const img = await loadImage(SAMPLE);
    upright = createCanvas(img.width, img.height);
    upright.getContext("2d").drawImage(img, 0, 0);
  }, 300_000);
  afterAll(() => indra.destroy());

  test("a page lying a quarter turn is turned, and reads in full", async () => {
    const turned = await turnedIfSideways(indra, uprightQuarter(upright, 270), NO_LINES);
    expect(turned).not.toBeNull();
    expect([turned!.canvas.width, turned!.canvas.height]).toEqual([upright.width, upright.height]);
    expect((await indra.convert(turned!.canvas as never)).markdown).toContain("Heat Flow in a Thin Rod");
  }, 120_000);

  test("an upright page is left as given", async () => {
    expect(await turnedIfSideways(indra, upright, NO_LINES)).toBeNull();
  }, 120_000);
});
