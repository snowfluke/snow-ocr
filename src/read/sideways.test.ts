import { describe, expect, test } from "bun:test";
import { printRunsSideways } from "./sideways.ts";

/** `n` boxes of `w` x `h`, stacked. */
const boxes = (n: number, w: number, h: number) => Array.from({ length: n }, (_, i) => [0, i * (h + 4), w, i * (h + 4) + h]);

describe("printRunsSideways", () => {
  test("a page number upright, a table of 25 lines on the turned page", () => {
    expect(printRunsSideways([[100, 20, 140, 36], [60, 1300, 500, 1312]], boxes(25, 600, 14))).toBe(true);
  });
  test("a slide with a few upright lines: the turned page shows stubs, not lines", () => {
    expect(printRunsSideways(boxes(6, 900, 60), boxes(40, 30, 28))).toBe(false);
  });
  test("a page of upright text is not checked further", () => {
    expect(printRunsSideways(boxes(40, 600, 14), boxes(200, 600, 14))).toBe(false);
  });
  test("few wide lines on the turned page are not enough", () => {
    expect(printRunsSideways([[100, 20, 140, 36]], boxes(4, 600, 14))).toBe(false);
  });
});
