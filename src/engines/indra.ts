// Adapter for ppu-indra-ocr. Indra is the second reader in fusion, the whole
// reader in quick mode, and the reader of print too small for Paddle's layout
// pipeline, which it reads at twice the size.
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { IndraOcrService, type Page as IndraPage } from "ppu-indra-ocr";
import type { Rect } from "../fusion/geometry.ts";
import type { PlacedLine } from "../fusion/match-lines.ts";
import { splitInlineMath } from "../page/segments.ts";
import type { Block, Line, TextRole } from "../page/types.ts";
import type { EngineSession } from "./session.ts";

export async function openIndra(session: EngineSession): Promise<IndraOcrService> {
  // Set, not left to the defaults: math and lm are on in Node and Bun but off
  // in a browser, and snow-ocr's rules were measured with both on. Headers and
  // footers stay out of the Markdown (Indra's default), as in the fused pages
  // (src/page/markdown.ts).
  const service = new IndraOcrService({ session, math: true, lm: true });
  await service.initialize();
  return service;
}

/**
 * Median line height below which Paddle's layout pipeline reads print as
 * noise and Indra is run on the page drawn at twice its size. On the Benchmars
 * pages any value from 8.5 to 11 px gave the same result; 10 sits in the
 * middle of that range. (ponytail: one threshold for every resolution; a
 * per-detector input-size rule would be the upgrade.)
 */
export const TINY_PRINT_PX = 10;

export function medianLineHeight(page: IndraPage): number {
  const h = page.lines.map((l) => l.box[3] - l.box[1]).sort((a, b) => a - b);
  return h.length ? h[h.length >> 1] : Number.POSITIVE_INFINITY;
}

/**
 * The page drawn at `factor` times its size. @napi-rs/canvas scales a canvas
 * source without smoothing, which cost Indra 17 points of F1 on the
 * Washington Post page (0.642 against 0.816), so the canvas is turned back
 * into an image first; that takes about 0.2 s and runs only on tiny print.
 */
export async function upscale(canvas: Canvas, factor: number): Promise<Canvas> {
  const image = await loadImage(canvas.toBuffer("image/png"));
  const out = createCanvas(Math.round(canvas.width * factor), Math.round(canvas.height * factor));
  const ctx = out.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, out.width, out.height);
  return out;
}

/**
 * Below this tilt, in degrees, a page is read as given. Paddle's own deskew
 * uses the same threshold; snow-ocr turns it off and straightens pages with
 * Indra's measurement instead (bench/RESULTS.md, "Distorted pages").
 */
export const MIN_TILT_DEGREES = 1;

/**
 * One text line as Indra's detector finds it, in pixels of the image it was
 * given: x0, y0, x1, y1 and the detector's score. Unlike the boxes of a
 * converted page, these are not mapped back from Indra's own straightening,
 * so they stay tight on a tilted or curled page.
 */
export type LineBox = readonly [x0: number, y0: number, x1: number, y1: number, score: number];

/**
 * Indra's detector boxes of `canvas`, read at a long side of `detLongSide`:
 * the model's own when undefined, DENSE_LONG_SIDE on a page whose lines merge
 * (dense-print.ts).
 */
export async function detectLines(indra: IndraOcrService, canvas: Canvas, detLongSide: number | undefined): Promise<LineBox[]> {
  return indra.pipeline.detect(await indra.toGray(canvas as never), detLongSide);
}

/** `canvas` turned back by Indra's measured tilt (`skew`, degrees), on white, grown to hold the whole page. */
export async function untilted(canvas: Canvas, skew: number): Promise<Canvas> {
  const r = (-skew * Math.PI) / 180, cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r));
  const image = await loadImage(canvas.toBuffer("image/png"));
  const out = createCanvas(Math.ceil(canvas.width * cos + canvas.height * sin), Math.ceil(canvas.width * sin + canvas.height * cos));
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate(r);
  ctx.drawImage(image, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/**
 * `canvas` turned upright. Indra's `rotation` is how far the page as given is
 * turned counter-clockwise from upright (a page turned a quarter clockwise
 * reports 270), so it is turned back clockwise by that much. Checked against
 * Indra in line-reader.integration.test.ts.
 */
export function uprightQuarter(canvas: Canvas, rotation: 90 | 270): Canvas {
  const out = createCanvas(canvas.height, canvas.width);
  const ctx = out.getContext("2d");
  ctx.translate(out.width / 2, out.height / 2);
  ctx.rotate((rotation * Math.PI) / 180);
  ctx.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
  return out;
}

/**
 * Indra's `rotation` as snow-ocr reports a page's rotation: degrees
 * counter-clockwise that turn the page upright, as ppu-paddle-ocr counts. Indra
 * counts the other way (how far the page is already turned counter-clockwise),
 * so a page turned a quarter clockwise is 270 in Indra and 90 here.
 */
export const uprightTurn = (indraRotation: number): number => (360 - indraRotation) % 360;

/**
 * `box` on the upright page Indra read mapped back to the page as given,
 * `width` x `height`. Indra's `rotation` is how far the page as given is
 * turned counter-clockwise from upright, so the box is turned that way too.
 * The inverse of uprightQuarter.
 */
export function boxOnInput(box: Rect, rotation: number, width: number, height: number): Rect {
  switch (rotation) {
    case 0:
      return box;
    case 90:
      return { x0: box.y0, y0: height - box.x1, x1: box.y1, y1: height - box.x0 };
    case 180:
      return { x0: width - box.x1, y0: height - box.y1, x1: width - box.x0, y1: height - box.y0 };
    case 270:
      return { x0: width - box.y1, y0: box.x0, x1: width - box.y0, y1: box.x1 };
    default:
      throw new RangeError(`Indra turned a page ${rotation} degrees; only quarter turns are known`);
  }
}

const rectOf = (b: readonly number[], scale: number): Rect => ({ x0: b[0] / scale, y0: b[1] / scale, x1: b[2] / scale, y1: b[3] / scale });

/**
 * Indra's lines in the input image's pixels, for pairing with Paddle's lines.
 * Empty when Indra turned the page, found it tilted, or read it in vertical
 * columns, because its boxes are then on a different page frame than Paddle's.
 */
export function indraPlacedLines(page: IndraPage, scale = 1): PlacedLine[] {
  if (page.rotation !== 0 || Math.abs(page.skew) >= MIN_TILT_DEGREES || page.vertical) return [];
  return page.lines.map((l) => ({ rect: rectOf(l.box, scale), text: l.text, conf: l.conf }));
}

const ROLE_OF: Record<string, TextRole> = {
  "Page-Header": "furniture",
  "Page-Footer": "furniture",
  "List-Group": "list",
  Caption: "caption",
  Footnote: "footnote",
  "Table-Of-Contents": "contents",
  Form: "other",
  Table: "other",
};

/**
 * Indra's layout blocks as page blocks. Indra writes its own markdown, which
 * the page keeps; these blocks give callers the same structure as a fused page.
 */
export function indraBlocks(page: IndraPage, scale = 1): Block[] {
  const lines = page.lines.map((l) => ({ rect: rectOf(l.box, scale), line: { segments: splitInlineMath(l.text, rectOf(l.box, scale)) } as Line }));
  return page.blocks.map((b): Block => {
    const box = rectOf(b.bbox, scale);
    const inside = lines.filter(({ rect }) => {
      const cx = (rect.x0 + rect.x1) / 2, cy = (rect.y0 + rect.y1) / 2;
      return cx >= box.x0 && cx <= box.x1 && cy >= box.y0 && cy <= box.y1;
    }).map((l) => l.line);
    if (b.label === "Section-Header") return { kind: "heading", box, level: 2, lines: inside };
    return { kind: "text", box, role: ROLE_OF[b.label] ?? "paragraph", lines: inside };
  });
}
