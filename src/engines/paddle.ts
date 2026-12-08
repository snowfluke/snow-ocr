// Adapter for ppu-paddle-ocr's document pipeline: layout, reading order,
// lines, tables and formulas. Its blocks become the page's skeleton, which
// the other engines then check.
import { MODEL_PRESETS, PaddleOcrService, type DocumentBlock, type DocumentItem, type DocumentResult } from "ppu-paddle-ocr";
import type { Rect } from "../fusion/geometry.ts";
import { figureTextIsContent } from "../page/figure-text.ts";
import type { Block, Line, TextRole } from "../page/types.ts";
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
 * A Paddle service for ArbDR alone, for text-line reads in quick mode, where
 * the document service is not open. ppu-paddle-ocr also loads its text
 * detector and recognizer here (PP-OCRv6 small), which these reads do not use.
 * (ponytail: an unwarp-only service would skip them; ppu-paddle-ocr has no
 * option for that yet.)
 */
export async function openFlattener(session: EngineSession, gpu: GpuProvider, flattening: Flattening): Promise<PaddleOcrService> {
  const service = new PaddleOcrService({
    model: RECOGNIZER,
    unwarping: { enabled: true, ...flattening },
    session,
    ...(gpu ? { sessions: { unwarping: { executionProviders: [gpu] } } } : {}),
  });
  await service.initialize();
  return service;
}

const rectOf = (b:{ x: number; y: number; width: number; height: number }): Rect => ({ x0: b.x, y0: b.y, x1: b.x + b.width, y1: b.y + b.height });

function lineOf(items: readonly DocumentItem[]): Line {
  return { segments: items.map((i) => ({ kind: i.kind === "formula" ? "math" : "text", text: i.text, box: rectOf(i.box) })) };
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

function blockOf(b: DocumentBlock, width: number, height: number): Block {
  const box = rectOf(b.box);
  switch (b.type) {
    case "heading":
      return { kind: "heading", box, level: b.level, lines: b.lines.map(lineOf) };
    case "table":
      return { kind: "table", box, html: b.html };
    case "formula":
      return { kind: "formula", box, latex: b.latex };
    case "code":
      return { kind: "code", box, code: b.code };
    case "figure":
      return { kind: "figure", box, lines: b.lines.map(lineOf), textIsContent: figureTextIsContent(box, width, height) };
    case "text":
      // A display formula the formula reader gave up on comes back as text
      // recognition of the formula image, which is noise in the body text.
      if (b.label === "display_formula") return { kind: "text", box, role: "unread-formula", lines: b.lines.map(lineOf) };
      return { kind: "text", box, role: roleOf(b.label), lines: b.lines.map(lineOf) };
  }
}

export function paddleBlocks(result: DocumentResult, width: number, height: number): Block[] {
  return result.blocks.map((b) => blockOf(b, width, height));
}
