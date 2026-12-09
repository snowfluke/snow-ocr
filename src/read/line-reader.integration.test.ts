// Loads Indra (quick mode's models), so it runs with `bun test src/read`.
// It checks that text lines come back with their boxes on the image as given,
// also when Indra had to turn the page to read it.
import { afterAll, beforeAll, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { deviceProfile } from "../device/profile.ts";
import { uprightQuarter } from "../engines/indra.ts";
import { sessionSettings } from "../engines/session.ts";
import type { Rect } from "../fusion/geometry.ts";
import type { TextPage } from "../page/types.ts";
import { readLinesFile } from "./line-reader.ts";
import { closeEngines, openEngines, type Engines } from "./page-reader.ts";

const SAMPLE = fileURLToPath(new URL("../../assets/sample-page.png", import.meta.url));
const PHOTO = fileURLToPath(new URL("../../assets/sample-photo.jpg", import.meta.url));
const HEADING = "Heat Flow in a Thin Rod";

let engines: Engines;
beforeAll(async () => {
  engines = await openEngines("quick", { ...sessionSettings(deviceProfile("quick", { gpu: false, workers: 1 })), onSessionFallback: () => {} }, null);
});
afterAll(() => closeEngines(engines));

async function linesOf(bytes: Uint8Array): Promise<TextPage> {
  const pages: TextPage[] = [];
  for await (const p of readLinesFile(engines, "image", bytes)) pages.push(p);
  expect(pages).toHaveLength(1);
  return pages[0]!;
}
const headingBox = (p: TextPage): Rect => p.lines.find((l) => l.text.includes(HEADING))!.box;

test("reads the sample page as lines with boxes and confidence", async () => {
  const page = await linesOf(new Uint8Array(await readFile(SAMPLE)));
  expect(page.text).toContain(HEADING);
  expect(page.rotation).toBe(0);
  for (const l of page.lines) {
    expect(l.confidence).toBeGreaterThan(0);
    expect(l.confidence).toBeLessThanOrEqual(1);
    expect(l.box.x0).toBeGreaterThanOrEqual(0);
    expect(l.box.x1).toBeLessThanOrEqual(page.width + 1);
    expect(l.box.y1).toBeLessThanOrEqual(page.height + 1);
  }
}, 120_000);

test("puts the boxes of a page given sideways on the sideways image", async () => {
  const upright = await linesOf(new Uint8Array(await readFile(SAMPLE)));
  // The sample turned a quarter clockwise: a point (x, y) of the upright page moves to (H - y, x).
  const img = await loadImage(SAMPLE);
  const turned = createCanvas(img.height, img.width);
  const ctx = turned.getContext("2d");
  ctx.translate(img.height, 0);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, 0, 0);
  const page = await linesOf(new Uint8Array(turned.toBuffer("image/png")));
  // snow-ocr reports the counter-clockwise turn that makes the page upright: a quarter clockwise is 90.
  expect(page.rotation).toBe(90);
  expect([page.width, page.height]).toEqual([img.height, img.width]);
  const u = headingBox(upright);
  const expected = { x0: img.height - u.y1, y0: u.x0, x1: img.height - u.y0, y1: u.x1 };
  const got = headingBox(page);
  for (const k of ["x0", "y0", "x1", "y1"] as const) expect(Math.abs(got[k] - expected[k])).toBeLessThan(4);
}, 120_000);

test("uprightQuarter turns a page by Indra's rotation to upright", async () => {
  const img = await loadImage(SAMPLE);
  for (const clockwise of [true, false]) {
    const turned = createCanvas(img.height, img.width);
    const ctx = turned.getContext("2d");
    if (clockwise) {
      ctx.translate(img.height, 0);
      ctx.rotate(Math.PI / 2);
    } else {
      ctx.translate(0, img.width);
      ctx.rotate(-Math.PI / 2);
    }
    ctx.drawImage(img, 0, 0);
    const read = await engines.indra.convert(turned as never);
    const upright = await engines.indra.convert(uprightQuarter(turned, read.rotation as 90 | 270) as never);
    expect(upright.rotation).toBe(0);
  }
}, 120_000);

test("flattens a bent photo and keeps its line boxes on the photo", async () => {
  const page = await linesOf(new Uint8Array(await readFile(PHOTO)));
  expect(page.timings.flatten).toBeGreaterThan(0);
  // The heading and the header are read whole on the flattened page.
  expect(page.text).toContain(HEADING);
  expect(page.text).toContain("Field Notes on Heat");
  for (const l of page.lines) {
    expect(l.box.x0).toBeGreaterThanOrEqual(0);
    expect(l.box.y0).toBeGreaterThanOrEqual(0);
    expect(l.box.x1).toBeLessThanOrEqual(page.width);
    expect(l.box.y1).toBeLessThanOrEqual(page.height);
  }
  // Reading order runs down the photo: the heading is above the last line.
  expect(headingBox(page).y0).toBeLessThan(page.lines.at(-1)!.box.y0);
}, 180_000);
