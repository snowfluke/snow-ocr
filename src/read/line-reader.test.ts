import { describe, expect, test } from "bun:test";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { uprightQuarter } from "../engines/indra.ts";
import { boxOnInput } from "./line-reader.ts";

/** A white 6 x 4 page with a black 2 x 1 mark at (1, 2). */
const MARK = { x0: 1, y0: 2, x1: 3, y1: 3 };
function page() {
  const c = createCanvas(6, 4);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 6, 4);
  ctx.fillStyle = "#000";
  ctx.fillRect(MARK.x0, MARK.y0, MARK.x1 - MARK.x0, MARK.y1 - MARK.y0);
  return c;
}

/** The smallest rectangle around the black pixels. */
function markOn(c: Canvas) {
  const { data } = c.getContext("2d").getImageData(0, 0, c.width, c.height);
  const r = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
    if (data[(y * c.width + x) * 4]! >= 128) continue;
    r.x0 = Math.min(r.x0, x); r.y0 = Math.min(r.y0, y); r.x1 = Math.max(r.x1, x + 1); r.y1 = Math.max(r.y1, y + 1);
  }
  return r;
}

describe("boxOnInput", () => {
  // The page is turned as Indra turns it (uprightQuarter); a box found on the turned page must land back on the mark.
  for (const rotation of [90, 270] as const) {
    test(`maps a box on a page turned ${rotation} degrees back to the page as given`, () => {
      expect(boxOnInput(markOn(uprightQuarter(page(), rotation)), rotation, 6, 4)).toEqual(MARK);
    });
  }
  test("maps a box on a page turned upside down back", () => {
    const c = createCanvas(6, 4);
    const ctx = c.getContext("2d");
    ctx.translate(6, 4);
    ctx.rotate(Math.PI);
    ctx.drawImage(page(), 0, 0);
    expect(boxOnInput(markOn(c), 180, 6, 4)).toEqual(MARK);
  });
  test("keeps a box on an upright page", () => {
    expect(boxOnInput(MARK, 0, 6, 4)).toBe(MARK);
  });
});
