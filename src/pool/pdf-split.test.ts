import { describe, expect, test } from "bun:test";
import { pdfPageRuns } from "./pdf-split.ts";

describe("pdfPageRuns", () => {
  test("covers every page once, in order, in about two runs per worker", () => {
    const runs = pdfPageRuns(10, 2);
    expect(runs.flat()).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(runs.length).toBe(4);
  });
  test("keeps a short PDF to one page per run, and one worker to one run", () => {
    expect(pdfPageRuns(3, 4)).toEqual([[1], [2], [3]]);
    expect(pdfPageRuns(5, 1)).toEqual([[1, 2, 3, 4, 5]]);
  });
});
