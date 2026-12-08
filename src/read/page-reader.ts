// Reads one page image with the engines of one process. This is the only
// place that decides which engines read a page, and in which order.
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import type { DocumentResult, PaddleOcrService } from "ppu-paddle-ocr";
import type { ReadMode } from "../device/profile.ts";
import { indraBlocks, indraPlacedLines, medianLineHeight, MIN_TILT_DEGREES, openIndra, TINY_PRINT_PX, untilted, upscale } from "../engines/indra.ts";
import { openFlattener, openPaddle, paddleBlocks } from "../engines/paddle.ts";
import { installIndraAssist, type AssistedPaddle } from "../engines/indra-assist.ts";
import { FLATTENING, flattenIfBent, type Flattener } from "./page-curl.ts";
import { indraIsEnough } from "./page-route.ts";
import type { EngineSession, GpuProvider } from "../engines/session.ts";
import { fusePage } from "../fusion/fuse-page.ts";
import { tidyIndraMarkdown, toMarkdown } from "../page/markdown.ts";
import type { Page } from "../page/types.ts";

export type Engines =
  | { mode: "quick"; indra: IndraOcrService; flattener: Flattener }
  | { mode: "document"; indra: IndraOcrService; paddle: PaddleOcrService; assisted: AssistedPaddle; flattener: Flattener };

/** ArbDR through the document service, which also owns it and closes it. */
export function documentFlattener(paddle: PaddleOcrService): Flattener {
  return { unwarp: (page) => paddle.unwarp(page as never), close: async () => {} };
}

/** ArbDR opened on the first page that needs it: quick mode reads documents without it, and only text-line reads use it. */
export function quickFlattener(session: EngineSession, gpu: GpuProvider): Flattener {
  let opened: Promise<PaddleOcrService> | null = null;
  return {
    unwarp: async (page) => (await (opened ??= openFlattener(session, gpu, FLATTENING))).unwarp(page as never),
    close: async () => {
      if (opened) await (await opened).destroy();
    },
  };
}

/** Opens the engines on the CPU; with `gpu`, the fixed-shape models (Paddle's layout, ArbDR) go to the GPU. */
export async function openEngines(mode: ReadMode, session: EngineSession, gpu: GpuProvider): Promise<Engines> {
  const indra = await openIndra(session);
  if (mode === "quick") return { mode, indra, flattener: quickFlattener(session, gpu) };
  const paddle = await openPaddle(session, gpu, FLATTENING);
  return { mode, indra, paddle, assisted: installIndraAssist(paddle, indra), flattener: documentFlattener(paddle) };
}

export async function closeEngines(e: Engines): Promise<void> {
  await e.indra.destroy();
  await e.flattener.close();
  if (e.mode === "document") await e.paddle.destroy();
}

/** RGBA pixels, as a rendered PDF page arrives, drawn on a canvas the engines accept. */
export function canvasFromPixels(data: Uint8ClampedArray, width: number, height: number): Canvas {
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  const img = ctx.createImageData(width, height);
  img.data.set(data);
  ctx.putImageData(img, 0, 0);
  return canvas;
}

function indraPage(page: IndraPage, source: "indra" | "indra-upscaled", scale: number, tilt: number, width: number, height: number, timings: Record<string, number>): Page {
  return { blocks: indraBlocks(page, scale), markdown: tidyIndraMarkdown(page.markdown ?? page.text), source, rotation: page.rotation + tilt, width, height, timings };
}

const since = (t: number) => Math.round(performance.now() - t);

/**
 * Reads one page. `paddleResult` is Paddle's reading when the caller already
 * has it (the PDF path asks Paddle first, to use the text layer).
 */
export async function readPage(e: Engines, input: Canvas, paddleResult?: DocumentResult): Promise<Page> {
  const t0 = performance.now();
  const timings: Record<string, number> = {};

  let t = performance.now();
  let indra = await e.indra.convert(input as never);
  timings.indra = since(t);

  // A bent photo is flattened before the rest reads it (page-curl.ts). If it
  // is not flattened, a page turned a quarter stays as given for Paddle's
  // orientation classifier. A PDF page arrives with Paddle's reading already done.
  if (e.mode === "document" && !paddleResult) {
    t = performance.now();
    const flat = await flattenIfBent(e.flattener, input, indra.rotation);
    timings.bend = since(t);
    if (flat) {
      t = performance.now();
      input = flat.canvas;
      indra = await e.indra.convert(input as never);
      timings.flatten = since(t);
    }
  }

  // A tilted page is straightened with Indra's measurement before anything
  // else reads it, so Paddle and Indra share one upright frame. Quarter turns
  // stay with Paddle's orientation classifier. (ponytail: a page both turned
  // a quarter and tilted is read tilted; straightening after Paddle's turn
  // would cover it.)
  let canvas = input;
  let tilt = 0;
  if (e.mode === "document" && !paddleResult && indra.rotation === 0 && Math.abs(indra.skew) >= MIN_TILT_DEGREES) {
    t = performance.now();
    tilt = indra.skew;
    canvas = await untilted(input, tilt);
    indra = await e.indra.convert(canvas as never);
    timings.untilt = since(t);
  }
  const { width, height } = canvas;

  if (medianLineHeight(indra) < TINY_PRINT_PX) {
    t = performance.now();
    const big = await e.indra.convert((await upscale(canvas, 2)) as never);
    timings.indraUpscaled = since(t);
    timings.total = since(t0);
    return indraPage(big, "indra-upscaled", 2, tilt, width, height, timings);
  }
  if (e.mode === "quick" || (!paddleResult && indraIsEnough(indra))) {
    timings.total = since(t0);
    return indraPage(indra, "indra", 1, tilt, width, height, timings);
  }
  // Indra's detector boxes go to Paddle, so Paddle does not detect the lines again.
  const boxes = !paddleResult ? await e.indra.detect(canvas as never) : [];

  t = performance.now();
  const indraLines = indraPlacedLines(indra);
  const paddle = paddleResult ?? (await e.assisted(canvas, { lines: indraLines, boxes }));
  timings.paddle = since(t);

  t = performance.now();
  const blocks = fusePage({ blocks: paddleBlocks(paddle, width, height), rotated: paddle.rotation !== 0, indra: indraLines });
  const markdown = toMarkdown(blocks);
  timings.fusion = since(t);
  timings.total = since(t0);
  return { blocks, markdown, source: "fusion", rotation: paddle.rotation + tilt, width, height, timings };
}
