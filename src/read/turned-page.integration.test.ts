// Loads the document engines, so it runs with `bun test src/read`. Checks a
// page given lying a quarter turn: the page reader turns it upright by
// Indra's reading, both engines read the upright page, and the page reports
// the turn and its boxes on the page as read.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { deviceProfile } from "../device/profile.ts";
import { uprightQuarter } from "../engines/indra.ts";
import { sessionSettings } from "../engines/session.ts";
import type { Page } from "../page/types.ts";
import { closeEngines, openEngines, readPage, type Engines } from "./page-reader.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));

describe("a page lying a quarter turn", () => {
  let engines: Engines, upright: Canvas, asGiven: Page, clockwise: Page, counterClockwise: Page;
  beforeAll(async () => {
    engines = await openEngines("document", { ...sessionSettings(deviceProfile("document", { gpu: false, workers: 1 })), onSessionFallback: () => {} }, null);
    const img = await loadImage(SAMPLE);
    upright = createCanvas(img.width, img.height);
    upright.getContext("2d").drawImage(img, 0, 0);
    asGiven = await readPage(engines, upright);
    // uprightQuarter turns clockwise by its angle: 90 lays the page a quarter clockwise.
    clockwise = await readPage(engines, uprightQuarter(upright, 90));
    counterClockwise = await readPage(engines, uprightQuarter(upright, 270));
  }, 600_000);
  afterAll(() => closeEngines(engines));

  test("reports the counter-clockwise turn that makes the page upright", () => {
    expect(asGiven.rotation).toBe(0);
    expect(clockwise.rotation).toBe(90);
    expect(counterClockwise.rotation).toBe(270);
  });
  test("is read by the same route, with the same words, as the upright page", () => {
    for (const page of [clockwise, counterClockwise]) {
      expect(page.source).toBe(asGiven.source);
      expect(page.markdown).toContain("Heat Flow in a Thin Rod");
      expect(page.markdown).toContain("Aluminium");
      expect(page.markdown).toContain("<table>");
    }
  });
  test("returns the size and the boxes of the page as read, upright", () => {
    for (const page of [clockwise, counterClockwise]) {
      expect([page.width, page.height]).toEqual([upright.width, upright.height]);
      expect(page.blocks.length).toBe(asGiven.blocks.length);
      for (const b of page.blocks) {
        expect(b.box.x1).toBeLessThanOrEqual(upright.width + 1);
        expect(b.box.y1).toBeLessThanOrEqual(upright.height + 1);
      }
    }
  });
});
