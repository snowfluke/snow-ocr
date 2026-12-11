import { describe, expect, test } from "bun:test";
import { linesMerged } from "./dense-print.ts";

/** `n` lines of height `h`, `pitch` apart, in one column. */
const column = (n: number, h: number, pitch: number) => Array.from({ length: n }, (_, i) => [10, i * pitch, 500, i * pitch + h, 0.9]);

describe("linesMerged", () => {
  test("lines drawn on top of each other at the default side and split at the larger side", () => {
    // 20 boxes each two lines tall that overlap their neighbours, then 60 single lines 1.5 times as tall as a line at 1,024.
    expect(linesMerged(column(20, 11, 7), column(60, 16, 17))).toBe(true);
  });
  test("the same lines at both sides", () => {
    expect(linesMerged(column(40, 10, 15), column(40, 15, 22))).toBe(false);
  });
  test("more boxes at the larger side, but taller blobs", () => {
    expect(linesMerged(column(10, 30, 25), column(40, 100, 40))).toBe(false);
  });
  test("no boxes at the default side", () => {
    expect(linesMerged([], column(5, 10, 20))).toBe(false);
  });
});
