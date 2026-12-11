// Adapter for ppu-paddle-ocr's document pipeline: layout, reading order,
// lines, tables and formulas. Its blocks become the page's skeleton, which
// the other engines then check.
import type { Canvas } from "@napi-rs/canvas";
import { MODEL_PRESETS, PaddleOcrService, type DocumentBlock, type DocumentItem, type DocumentResult, type PageOrientationResult, type RecognitionResult, type UnwarpResult } from "ppu-paddle-ocr";
import type { PaddleBox } from "./indra-assist.ts";
import type { Rect } from "../fusion/geometry.ts";
import { figureTextIsContent } from "../page/figure-text.ts";
import type { Block, Line, Segment, TextRole } from "../page/types.ts";
import { modelBytes, type ModelFile } from "./model-files.ts";
import type { EngineSession, GpuProvider } from "./session.ts";

/**
 * PP-OCRv6 small: on the Benchmars pages it read within 0.3 points of medium
 * at a third of the time (published word F1 0.8956 vs 0.8981, p50 4.3 s vs 12.5 s).
 */
const RECOGNIZER = MODEL_PRESETS["v6-small"];

/**
 * PP-DocLayoutV3 with int8 convolutions in the backbone and the first part of
 * the encoder (graph nodes before 260, static QDQ, per-channel, calibrated on
 * 40 OmniDocBench pages); the late encoder and the detection head stay fp32.
 * Quantizing every convolution kept only half the layout boxes and cost 0.9
 * points. This one scored 0.9628 against 0.9621 and 0.9520 against 0.9533 on
 * pages tilted 15 degrees, for 6% more pages per minute on a 6-core laptop
 * (bench/RESULTS.md, "layout: int8 backbone"). The cut at node 300 was as
 * fast and lost more on tilted pages.
 */
const LAYOUT: ModelFile = {
  url: "https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/2402055d5e08b3e153d4e499edd62424070bd371/layout/PP-DocLayoutV3-int8-backbone.onnx",
  sha256: "5ff3896a6119853f948c85f8c978c4a16ce1e4beedbf065e8d9606749b24da8b",
};

/**
 * Line orientation is off: the Benchmars pages read as well or better without
 * it on both halves, also when turned or photographed (bench/RESULTS.md).
 * Page orientation stays on: its classifier was right on 99.4% of turned
 * pages. Deskew is off: on newspaper pages tilted 5 or 15 degrees it measured
 * up to -45 and turned them unreadable; the page reader straightens pages with
 * Indra's measurement instead (untilted in indra.ts).
 */
const DOCUMENT_STAGES = { enabled: true, textlineOrientation: false, deskew: false } as const;

/** How the page reader flattens photos, as ppu-paddle-ocr's unwarping options (the rule is in src/read/page-curl.ts). */
export type Flattening = { method: "arbdr"; flatLimitDegrees: number; skipLandscape: boolean };

/**
 * Paddle's document service. Its unwarping is loaded for `unwarp()`, which
 * the page reader calls itself, before any engine reads the page; every read
 * passes `unwarp: false`. With `gpu`, the models whose input size is fixed
 * (layout and ArbDR's three stages) run on it and every other model on the
 * CPU: on an RTX 3050 the layout model ran 9 times faster on CUDA and
 * SLANet_plus 5 times slower, and the int8 formula encoder read worse and
 * slower (edit distance 0.1761 against 0.1707; bench/RESULTS.md, 2026-12-08).
 */
export async function openPaddle(session: EngineSession, gpu: GpuProvider, flattening: Flattening): Promise<PaddleOcrService> {
  const onGpu = gpu ? { executionProviders: [gpu] } : null;
  const service = new PaddleOcrService({
    model: { ...RECOGNIZER, layout: await modelBytes(LAYOUT) },
    document: DOCUMENT_STAGES,
    unwarping: { enabled: true, ...flattening },
    session,
    ...(onGpu ? { sessions: { layout: onGpu, unwarping: onGpu } } : {}),
  });
  await service.initialize();
  return service;
}

/**
 * Paddle's single stages that text-line reads use, and that document reads
 * use for flattening: ArbDR, the page orientation classifier, and the
 * recognizer reading boxes another detector found (ppu-paddle-ocr 6.11).
 */
export type PaddleStages = {
  unwarp(page: Canvas): Promise<UnwarpResult>;
  orient(page: Canvas): Promise<PageOrientationResult>;
  recognizeBoxes(page: Canvas, boxes: readonly PaddleBox[]): Promise<RecognitionResult[]>;
  close(): Promise<void>;
};

/** The stages from a service that is already open, and closed by its owner: the document service. */
export function stagesOf(paddle: PaddleOcrService): PaddleStages {
  return {
    unwarp: (page) => paddle.unwarp(page as never),
    orient: (page) => paddle.orient(page as never),
    recognizeBoxes: (page, boxes) => paddle.recognizeBoxes(page as never, boxes),
    close: async () => {},
  };
}

/**
 * The stages for quick mode, where the document service is not open: a
 * service with the recognizer, ArbDR and the page orientation classifier,
 * opened on the first call, because quick document reads use none of them.
 * (ponytail: the text detector loads too, unused; ppu-paddle-ocr loads
 * detection and recognition together.)
 */
export function lazyStages(session: EngineSession, gpu: GpuProvider, flattening: Flattening): PaddleStages {
  let opened: Promise<PaddleOcrService> | null = null;
  const open = () =>
    (opened ??= (async () => {
      const service = new PaddleOcrService({
        model: RECOGNIZER,
        unwarping: { enabled: true, ...flattening },
        pageOrientation: { enabled: true },
        session,
        ...(gpu ? { sessions: { unwarping: { executionProviders: [gpu] } } } : {}),
      });
      await service.initialize();
      return service;
    })());
  return {
    unwarp: async (page) => (await open()).unwarp(page as never),
    orient: async (page) => (await open()).orient(page as never),
    recognizeBoxes: async (page, boxes) => (await open()).recognizeBoxes(page as never, boxes),
    close: async () => {
      if (opened) await (await opened).destroy();
    },
  };
}

const rectOf = (b:{ x: number; y: number; width: number; height: number }): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height });

/** Paddle's recognizer confidence (0 to 1) of each text segment it read, for fusion's confidence floor. */
export type SegmentConfidence = ReadonlyMap<Segment, number>;

function lineOf(items: readonly DocumentItem[], confidence: Map<Segment, number>): Line {
  return {
    segments: items.map((i) => {
      const s: Segment = { kind: i.kind === "formula" ? "math" : "text", text: i.text, box: rectOf(i.box) };
      if (s.kind === "text") confidence.set(s, i.confidence);
      return s;
    }),
  };
}

const FURNITURE = new Set(["header", "header_image", "footer", "footer_image", "number"]);

/** Layout labels mapped to roles; the four roles that keep line breaks match Paddle's own renderer. */
function roleOf(label: string): TextRole {
  if (FURNITURE.has(label)) return "furniture";
  if (label === "content") return "contents";
  if (label === "reference") return "reference";
  if (label === "algorithm" || label === "unassigned") return "other";
  if (label === "figure_title") return "caption";
  if (label === "footnote" || label === "vision_footnote") return "footnote";
  return "paragraph";
}

function blockOf(b: DocumentBlock, width: number, height: number, confidence: Map<Segment, number>): Block {
  const box = rectOf(b.box);
  const linesOf = (lines: readonly (readonly DocumentItem[])[]) => lines.map((l) => lineOf(l, confidence));
  switch (b.type) {
    case "heading":
      return { kind: "heading", box, level: b.level, lines: linesOf(b.lines) };
    case "table":
      return { kind: "table", box, html: b.html };
    case "formula":
      return { kind: "formula", box, latex: b.latex };
    case "code":
      return { kind: "code", box, code: b.code };
    case "figure":
      return { kind: "figure", box, lines: linesOf(b.lines), textIsContent: figureTextIsContent(box, width, height) };
    case "text":
      // A display formula the formula reader gave up on comes back as text
      // recognition of the formula image, which is noise in the body text.
      if (b.label === "display_formula") return { kind: "text", box, role: "unread-formula", lines: linesOf(b.lines) };
      return { kind: "text", box, role: roleOf(b.label), lines: linesOf(b.lines) };
  }
}

/** Paddle's blocks, with the recognizer confidence of each text segment. */
export function paddleBlocksWithConfidence(result: DocumentResult, width: number, height: number): { blocks: Block[]; confidence: SegmentConfidence } {
  const confidence = new Map<Segment, number>();
  return { blocks: result.blocks.map((b) => blockOf(b, width, height, confidence)), confidence };
}

export function paddleBlocks(result: DocumentResult, width: number, height: number): Block[] {
  return paddleBlocksWithConfidence(result, width, height).blocks;
}
