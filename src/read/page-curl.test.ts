import { describe, expect, test } from "bun:test";
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { LineBox } from "../engines/indra.ts";
import { isCurled } from "./page-curl.ts";

/** A white page with 10 lines of dark "text" 10 px tall, 600 px long, bowed down in the middle by `bow` px. */
function page(bow: number): { canvas: Canvas; lines: LineBox[] } {
  const canvas = createCanvas(800, 900);
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 800, 900);
  ctx.fillStyle = "#000";
  const lines: LineBox[] = [];
  for (let i = 0; i < 10; i++) {
    const top = 60 + i * 80;
    for (let x = 100; x < 700; x += 4) ctx.fillRect(x, top + bow * Math.sin((Math.PI * (x - 100)) / 600), 3, 10);
    lines.push([98, top - 4, 702, top + 14 + Math.max(0, bow), 1]);
  }
  return { canvas, lines };
}

describe("isCurled", () => {
  test("leaves a page with straight lines alone", () => {
    const { canvas, lines } = page(0);
    expect(isCurled(canvas, lines)).toBe(false);
  });
  test("finds a page whose lines bow", () => {
    const { canvas, lines } = page(6);
    expect(isCurled(canvas, lines)).toBe(true);
  });
  test("leaves a page with too few long lines alone", () => {
    const { canvas, lines } = page(6);
    expect(isCurled(canvas, lines.slice(0, 7))).toBe(false);
  });
});
