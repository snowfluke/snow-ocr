import { describe, expect, test } from "bun:test";
import { createCanvas } from "@napi-rs/canvas";
import { backgroundContrast, borderContrast, isFramedPhoto, pageCoverage } from "./page-curl.ts";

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

/** A 200 x 300 image: `outside` grey everywhere, a white page from (40, 60) to (160, 240). */
function framed(outside: number) {
  const c = createCanvas(200, 300);
  const g = c.getContext("2d");
  g.fillStyle = `rgb(${outside},${outside},${outside})`;
  g.fillRect(0, 0, 200, 300);
  g.fillStyle = "#fff";
  g.fillRect(40, 60, 120, 180);
  return c;
}
const pageQuad = [{ x: 40, y: 60 }, { x: 160, y: 60 }, { x: 160, y: 240 }, { x: 40, y: 240 }];

describe("backgroundContrast", () => {
  test("is the paper's brightness above a darker background", () => {
    expect(backgroundContrast(framed(150), pageQuad)).toBeCloseTo(105, -1);
  });
  test("is 0 around a page whose margin is its own white paper", () => {
    expect(backgroundContrast(framed(255), pageQuad)).toBe(0);
  });
  test("is null when the page fills the image", () => {
    expect(backgroundContrast(framed(150), [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 300 }, { x: 0, y: 300 }])).toBeNull();
  });
});

describe("borderContrast", () => {
  test("is the paper's brightness above a darker border", () => {
    expect(borderContrast(framed(150))).toBeCloseTo(105, -1);
  });
  test("is 0 when the border is the page's white paper", () => {
    expect(borderContrast(framed(255))).toBe(0);
  });
});

describe("isFramedPhoto", () => {
  test("is a flat page shown with darker background around it", () => {
    expect(isFramedPhoto({ coverage: 0.7, contrast: 60 })).toBe(true);
  });
  test("is not a page whose margin is its own paper", () => {
    expect(isFramedPhoto({ coverage: 0.7, contrast: 0 })).toBe(false);
  });
  test("is not a page that fills the image", () => {
    expect(isFramedPhoto({ coverage: 0.97, contrast: 60 })).toBe(false);
  });
});
