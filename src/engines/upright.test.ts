import { describe, expect, test } from "bun:test";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import { uprightQuarter } from "./indra.ts";

/** A 4 x 2 canvas, white, with one black pixel in its top-left corner. */
function marked() {
  const c = createCanvas(4, 2);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 4, 2);
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 1, 1);
  return c;
}
const isBlack = (c: Canvas, x: number, y: number) => c.getContext("2d").getImageData(x, y, 1, 1).data[0]! < 128;

describe("uprightQuarter", () => {
  test("turns a page Indra reports at 90 degrees back clockwise", () => {
    const c = uprightQuarter(marked(), 90);
    expect([c.width, c.height]).toEqual([2, 4]);
    // Clockwise, the top-left corner moves to the top-right.
    expect(isBlack(c, 1, 0)).toBe(true);
  });
  test("turns a page Indra reports at 270 degrees a quarter counter-clockwise, to the bottom-left", () => {
    expect(isBlack(uprightQuarter(marked(), 270), 0, 3)).toBe(true);
  });
});
