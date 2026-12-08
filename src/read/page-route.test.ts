import { describe, expect, test } from "bun:test";
import type { Page as IndraPage } from "ppu-indra-ocr";
import { indraIsEnough } from "./page-route.ts";

const pageOf = (lines: { text: string; conf: number }[]) => ({ lines: lines.map((l) => ({ ...l, box: [0, 0, 1, 1] })) }) as unknown as IndraPage;
const sure = { text: "plain words", conf: 0.99 };
const unsure = { text: "smudged", conf: 0.5 };

describe("indraIsEnough", () => {
  test("lets Indra read a page it is sure of", () => {
    expect(indraIsEnough(pageOf([sure, sure, sure, unsure]))).toBe(true);
  });
  test("sends a page with many unsure lines to the full pipeline", () => {
    expect(indraIsEnough(pageOf([sure, sure, unsure]))).toBe(false);
  });
  test("sends a page with math or currency to the full pipeline", () => {
    expect(indraIsEnough(pageOf([sure, { text: "costs $5", conf: 0.99 }]))).toBe(false);
  });
  test("sends a page without lines to the full pipeline", () => {
    expect(indraIsEnough(pageOf([]))).toBe(false);
  });
});
