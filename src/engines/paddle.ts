// Adapter for ppu-paddle-ocr's document pipeline: layout, reading order,
// lines, tables and formulas. Its blocks become the page's skeleton, which
// the other engines then check.
import * as ort from "onnxruntime-node";
import { MODEL_PRESETS, PaddleOcrService, type DocumentBlock, type DocumentItem, type DocumentResult } from "ppu-paddle-ocr";
import type { Rect } from "../fusion/geometry.ts";
import { figureTextIsContent } from "../page/figure-text.ts";
import type { Block, Line, TextRole } from "../page/types.ts";
import { installFormulaDecoder } from "./formula-decoder.ts";
import { modelBytes, type ModelFile } from "./model-files.ts";
import { openFixedShape, type EngineSession, type GpuProvider } from "./session.ts";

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

/** UVDoc page unwarping, pinned to the revision that holds the layout model. */
const UNWARP: ModelFile = {
  url: "https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/2402055d5e08b3e153d4e499edd62424070bd371/correction/UVDoc_grid.onnx",
  sha256: "5f7c399b3ecd8c9ba965cfa0a8ec5f5dd6e3ca6deef7b61a47b1b10dea54f168",
};

/**
 * Paddle's document service with the int8 formula decoder (formula-decoder.ts).
 * With `gpu`, the fixed-shape models (layout, UVDoc) run on it and every
 * other model on the CPU. The formula encoder also has a fixed shape but
 * stays on the CPU: its int8 file on CUDA read worse and slower (edit
 * distance 0.1761 against 0.1707, 358 against 317 ms per formula;
 * bench/RESULTS.md, 2026-12-08). Its destroy also releases the
 * decoder's sessions.
 */
export async function openPaddle(session: EngineSession, gpu: GpuProvider): Promise<PaddleOcrService> {
  // Unwarping is loaded but runs only when the page reader asks for it on a
  // curled page (src/read/page-curl.ts).
  const [layout, unwarping] = await Promise.all([modelBytes(LAYOUT), modelBytes(UNWARP)]);
  const service = new PaddleOcrService({ model: { ...RECOGNIZER, layout, unwarping }, document: DOCUMENT_STAGES, unwarping: { enabled: true }, session });
  const gpuModels = new Set<ArrayBufferLike>([layout, unwarping]);
  const placed = gpu ? placeOnGpu(service, gpuModels, session, gpu) : null;
  await service.initialize();
  if (placed && placed.size !== gpuModels.size) {
    throw new Error(`ppu-paddle-ocr changed: ${placed.size} of ${gpuModels.size} fixed-shape models reached its session factory`);
  }
  const { onSessionFallback: _, ...ortOptions } = session;
  const formulas = (service as unknown as { document?: { pipeline?: { stages?: { formulas?: unknown } } } }).document?.pipeline?.stages?.formulas;
  const release = await installFormulaDecoder(formulas, ortOptions, (file) => ort.InferenceSession.create(file, ortOptions));
  const destroy = service.destroy.bind(service);
  service.destroy = async () => {
    await release();
    await destroy();
  };
  return service;
}

/**
 * Makes ppu open the models whose bytes are in `models` on the GPU. ppu opens
 * every model through one session setting, so this wraps its session factory
 * and picks by buffer: ppu hands a caller's ArrayBuffer to the factory as is.
 * ponytail: depends on ppu-paddle-ocr 6.9.0's private `_createSession` (the
 * version is pinned; paddle-gpu.test.ts fails if the name goes, and
 * openPaddle throws if a model misses the factory). A per-model session
 * option in ppu would replace it.
 */
export function placeOnGpu(service: PaddleOcrService, models: ReadonlySet<ArrayBufferLike>, session: EngineSession, gpu: GpuProvider): Set<ArrayBufferLike> {
  const s = service as unknown as { _createSession?: (data: Uint8Array) => Promise<ort.InferenceSession> };
  const ownFactory = s._createSession?.bind(service);
  if (!ownFactory) throw new Error("ppu-paddle-ocr changed: PaddleOcrService._createSession is gone");
  // The models that reached the factory, so the caller can check none was missed.
  const placed = new Set<ArrayBufferLike>();
  s._createSession = (data) => {
    if (!models.has(data.buffer)) return ownFactory(data);
    placed.add(data.buffer);
    return openFixedShape(data, session, gpu);
  };
  return placed;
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
