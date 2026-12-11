import { describe, expect, test } from "bun:test";
import type { Page as IndraPage } from "ppu-indra-ocr";
import { indraIsEnough, paddleCannotRead } from "./page-route.ts";

const pageOf = (lines: { text: string; conf: number }[], labels: string[] = ["Text"]) =>
  ({ lines: lines.map((l) => ({ ...l, box: [0, 0, 1, 1] })), blocks: labels.map((label) => ({ label, bbox: [0, 0, 1, 1] })) }) as unknown as IndraPage;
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
  test("sends a page where Indra's layout reports a table to the full pipeline", () => {
    expect(indraIsEnough(pageOf([sure, sure, sure], ["Text", "Table"]))).toBe(false);
  });
});

describe("paddleCannotRead", () => {
  test("a Hebrew page", () => {
    expect(paddleCannotRead(pageOf([{ text: "הרחבה לביטוח סיכוני מים", conf: 0.99 }, { text: "page 12", conf: 0.99 }]))).toBe(true);
  });
  test("an English page with a few Cyrillic names, and a Chinese page", () => {
    expect(paddleCannotRead(pageOf([{ text: "The report quotes Иванов twice in the opening section", conf: 0.99 }]))).toBe(false);
    expect(paddleCannotRead(pageOf([{ text: "人教新起点英语五年级下册", conf: 0.99 }]))).toBe(false);
  });
  test("a page with digits only", () => {
    expect(paddleCannotRead(pageOf([{ text: "2024 12 31", conf: 0.99 }]))).toBe(false);
  });
});
