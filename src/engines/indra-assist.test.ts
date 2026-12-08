import { describe, expect, test } from "bun:test";
import { paddleBoxOf } from "./indra-assist.ts";

describe("paddleBoxOf", () => {
  test("pads Indra's tight box the way Paddle's detector does", () => {
    // A 10 px tall line: 2.7 above, 2.1 below, 4 left, 4.1 right.
    const b = paddleBoxOf([100, 50, 300, 60], 1000, 1000);
    expect(b.x).toBeCloseTo(96);
    expect(b.y).toBeCloseTo(47.3);
    expect(b.x + b.width).toBeCloseTo(304.1);
    expect(b.y + b.height).toBeCloseTo(62.1);
  });
  test("keeps the box inside the page", () => {
    expect(paddleBoxOf([0, 0, 20, 10], 21, 11)).toEqual({ x: 0, y: 0, width: 21, height: 11 });
  });
});
