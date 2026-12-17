// Reads one page image with the engines of one process. This is the only
// place that decides which engines read a page, and in which order.
import { createCanvas, type Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import type { DocumentResult, PaddleOcrService } from "ppu-paddle-ocr";
import type { ReadMode } from "../device/profile.ts";
import { detectLines, uprightTurn, indraBlocks, indraPlacedLines, medianLineHeight, MIN_TILT_DEGREES, openIndra, TINY_PRINT_PX, untilted, upscale } from "../engines/indra.ts";
import { figureRegions, lazyStages, openPaddle, paddleBlocksWithConfidence, stagesOf, type PaddleStages } from "../engines/paddle.ts";
import { installIndraAssist, type AssistedPaddle } from "../engines/indra-assist.ts";
import { DENSE_LONG_SIDE, hasMergedLines } from "../engines/dense-print.ts";
import { FLATTENING, flattenIfBent } from "./page-curl.ts";
import { figureHoldsText, indraIsEnough, paddleCannotRead } from "./page-route.ts";
import { turnedByIndra, turnedIfSideways } from "./sideways.ts";
import { rereadSparseBlocks } from "./sparse-block.ts";
import type { EngineSession, GpuProvider } from "../engines/session.ts";
import { fusePage } from "../fusion/fuse-page.ts";
import { tidyIndraMarkdown, toMarkdown, withHeldBackText } from "../page/markdown.ts";
import { scaledBlocks } from "../page/scale-blocks.ts";
import type { Block, Page } from "../page/types.ts";

export type Engines =
  | { mode: "quick"; indra: IndraOcrService; stages: PaddleStages }
  | { mode: "document"; indra: IndraOcrService; paddle: PaddleOcrService; assisted: AssistedPaddle; stages: PaddleStages };

/** Opens the engines on the CPU; with `gpu`, the fixed-shape models (Paddle's layout, ArbDR) go to the GPU. */
export async function openEngines(mode: ReadMode, session: EngineSession, gpu: GpuProvider): Promise<Engines> {
  const indra = await openIndra(session);
  if (mode === "quick") return { mode, indra, stages: lazyStages(session, gpu, FLATTENING) };
  const paddle = await openPaddle(session, gpu, FLATTENING);
  return { mode, indra, paddle, assisted: installIndraAssist(paddle, indra), stages: stagesOf(paddle, session, gpu, FLATTENING) };
}

export async function closeEngines(e: Engines): Promise<void> {
  await e.indra.destroy();
  await e.stages.close();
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
  return { blocks: indraBlocks(page, scale), markdown: tidyIndraMarkdown(page.markdown ?? page.text), source, rotation: uprightTurn(page.rotation) + tilt, width, height, timings };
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

  // Print that runs sideways (sideways.ts): the page is turned a quarter, and
  // every step below reads the turned page. A PDF page Paddle has read stays
  // as given, because Paddle's reading is on it. In quick mode a page Indra
  // reads as turned stays as given too: Indra reads it by itself.
  let quarter = 0;
  t = performance.now();
  const turned = paddleResult ? null : ((e.mode === "document" ? turnedByIndra(input, indra) : null) ?? (await turnedIfSideways(e.indra, input, indra)));
  timings.sidewaysCheck = since(t);
  if (turned) {
    t = performance.now();
    input = turned.canvas;
    indra = await e.indra.convert(input as never);
    quarter = uprightTurn(turned.rotation);
    timings.indraTurned = since(t);
  }

  // A bent photo is flattened before the rest reads it (page-curl.ts). A PDF
  // page arrives with Paddle's reading already done.
  if (e.mode === "document" && !paddleResult) {
    t = performance.now();
    const flat = await flattenIfBent(e.stages, e.indra, input, indra);
    if (flat) {
      input = flat.canvas;
      indra = flat.page;
      timings.flatten = since(t);
    } else timings.bend = since(t);
  }

  // A tilted page is straightened with Indra's measurement before anything
  // else reads it, so Paddle and Indra share one upright frame.
  let canvas = input;
  let tilt = 0;
  if (e.mode === "document" && !paddleResult && indra.rotation === 0 && Math.abs(indra.skew) >= MIN_TILT_DEGREES) {
    t = performance.now();
    tilt = indra.skew;
    canvas = await untilted(input, tilt);
    indra = await e.indra.convert(canvas as never);
    timings.untilt = since(t);
  }

  // Dense print whose lines merge at the detector's own side is read again
  // with the detector at DENSE_LONG_SIDE, by every step that follows.
  t = performance.now();
  const dense = await hasMergedLines(e.indra, canvas, indra);
  timings.denseCheck = since(t);
  let detLongSide: number | undefined;
  if (dense) {
    t = performance.now();
    detLongSide = DENSE_LONG_SIDE;
    indra = await e.indra.convert(canvas as never, { detLongSide });
    timings.indraDense = since(t);
  }
  const read = await readUpright(e, canvas, indra, paddleResult, tilt, t0, timings, detLongSide, turned !== null);
  const page = { ...read, markdown: withHeldBackText(read.markdown, read.blocks) };
  return quarter ? { ...page, rotation: (page.rotation + quarter) % 360 } : page;
}

/**
 * The rest of readPage, on a page that is upright and flat. `detLongSide` is
 * the long side Indra's detector reads the page at in every step: undefined
 * for the model's own, DENSE_LONG_SIDE on dense print. `turned` is true when
 * readPage turned the page upright itself.
 */
async function readUpright(e: Engines, canvas: Canvas, indra: IndraPage, paddleResult: DocumentResult | undefined, tilt: number, t0: number, timings: Record<string, number>, detLongSide: number | undefined, turned: boolean): Promise<Page> {
  let t: number;
  const { width, height } = canvas;

  if (medianLineHeight(indra) < TINY_PRINT_PX) {
    t = performance.now();
    const big = await upscale(canvas, 2);
    const bigIndra = await e.indra.convert(big as never, { detLongSide });
    timings.indraUpscaled = since(t);
    // ponytail: a PDF page arrives with Paddle's reading at PDF_DPI, so small
    // print there stays with Indra alone; rendering that page at twice the DPI
    // for Paddle would give it the same fusion.
    if (e.mode === "quick" || paddleResult || paddleCannotRead(bigIndra)) {
      timings.total = since(t0);
      return indraPage(bigIndra, "indra-upscaled", 2, tilt, width, height, timings);
    }
    // Paddle's layout reads print this small as noise, so both engines read
    // the page at twice its size. Fusing there, not taking Indra's reading
    // alone, keeps Paddle's figure rule: on the 94 DocParsingBench
    // manufacturing SOPs, drawings and charts whose text the reference leaves
    // out (bench/RESULTS.md, "Small print fused").
    const fused = await fusedBlocks(e, big, bigIndra, undefined, timings, detLongSide, turned);
    timings.total = since(t0);
    return { blocks: scaledBlocks(fused.blocks, 1 / 2), markdown: toMarkdown(fused.blocks), source: "fusion-upscaled", rotation: fused.rotation + tilt, width, height, timings };
  }
  if (e.mode === "quick" || (!paddleResult && paddleCannotRead(indra))) {
    timings.total = since(t0);
    return indraPage(indra, "indra", 1, tilt, width, height, timings);
  }
  if (!paddleResult && indraIsEnough(indra)) {
    // A chart's text, which Indra prints as body text, sends the page to fusion (page-route.ts).
    t = performance.now();
    const chartText = figureHoldsText(await figureRegions(e.paddle, canvas), indra, width, height);
    timings.figureCheck = since(t);
    if (!chartText) {
      timings.total = since(t0);
      return indraPage(indra, "indra", 1, tilt, width, height, timings);
    }
  }
  const fused = await fusedBlocks(e, canvas, indra, paddleResult, timings, detLongSide, turned);
  timings.total = since(t0);
  return { blocks: fused.blocks, markdown: toMarkdown(fused.blocks), source: "fusion", rotation: fused.rotation + tilt, width, height, timings };
}

/**
 * Paddle's blocks with each line checked against Indra's, in the pixels of
 * `canvas`. `turned`: the page reader turned `canvas` upright itself; when
 * Indra then reads it as upright, Paddle does not turn it again.
 */
async function fusedBlocks(e: Extract<Engines, { mode: "document" }>, canvas: Canvas, indra: IndraPage, paddleResult: DocumentResult | undefined, timings: Record<string, number>, detLongSide: number | undefined, turned: boolean): Promise<{ blocks: Block[]; rotation: number }> {
  // Indra's detector boxes go to Paddle, so Paddle does not detect the lines again.
  const boxes = !paddleResult ? await detectLines(e.indra, canvas, detLongSide) : [];

  let t = performance.now();
  const indraLines = indraPlacedLines(indra);
  const paddle = paddleResult ?? (await e.assisted(canvas, { lines: indraLines, boxes, detLongSide, upright: turned && indra.rotation === 0 }));
  timings.paddle = since(t);

  t = performance.now();
  const read = paddleBlocksWithConfidence(paddle, canvas.width, canvas.height);
  const fused = fusePage({ blocks: read.blocks, rotated: paddle.rotation !== 0, indra: indraLines, paddleConfidence: read.confidence });
  timings.fusion = since(t);
  // A page Paddle turned has its blocks on the turned page, so `canvas` holds no crop of them.
  if (paddle.rotation !== 0) return { blocks: fused, rotation: paddle.rotation };

  // A text block with few lines in it is read again as a crop (sparse-block.ts).
  t = performance.now();
  const blocks = await rereadSparseBlocks(e.indra, canvas, fused);
  timings.sparseBlocks = since(t);
  return { blocks, rotation: 0 };
}
