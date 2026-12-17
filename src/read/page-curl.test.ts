import { describe, expect, test } from "bun:test";
import { pageCoverage, takesFlattening } from "./page-curl.ts";

/** A mapping that puts the flattened page into the photo at a scale, from an offset. */
const scaled = (scale: number, dx = 0, dy = 0) => ({ pointToSource: (x: number, y: number) => ({ x: dx + x * scale, y: dy + y * scale }) });
const page = { width: 100, height: 200 };
const photo = { width: 100, height: 200 };

describe("pageCoverage", () => {
  test("is 1 when the page fills the photo", () => {
    expect(pageCoverage(scaled(1), page, photo)).toBeCloseTo(1, 1);
  });
  test("is the share of the photo inside the page", () => {
    expect(pageCoverage(scaled(0.5, 25, 50), page, photo)).toBeCloseTo(0.25, 1);
  });
});

describe("takesFlattening", () => {
  test("flattens a bent page", () => {
    expect(takesFlattening({ bend: 3, coverage: 1 })).toBe(true);
  });
  test("flattens a flat page that the photo shows with background around it", () => {
    expect(takesFlattening({ bend: 1, coverage: 0.7 })).toBe(true);
  });
  test("leaves a flat page that fills the image", () => {
    expect(takesFlattening({ bend: 1, coverage: 0.97 })).toBe(false);
  });
});
