import { describe, expect, test } from "bun:test";
import { canMeasureBend, FLATTEN_MAX_COVERAGE, FLATTEN_MIN_BEND, shouldFlatten } from "./page-curl.ts";

describe("shouldFlatten", () => {
  test("flattens a bent page that shows background around it", () => {
    expect(shouldFlatten({ degrees: FLATTEN_MIN_BEND + 1, coverage: FLATTEN_MAX_COVERAGE - 0.1 })).toBe(true);
  });
  test("leaves a bent page that fills its image, and a straight photo", () => {
    expect(shouldFlatten({ degrees: FLATTEN_MIN_BEND + 1, coverage: 1.02 })).toBe(false);
    expect(shouldFlatten({ degrees: 0.7, coverage: 0.75 })).toBe(false);
  });
});

describe("canMeasureBend", () => {
  test("measures portrait pages only", () => {
    expect(canMeasureBend({ width: 1240, height: 1754 })).toBe(true);
    expect(canMeasureBend({ width: 1600, height: 900 })).toBe(false);
  });
});
