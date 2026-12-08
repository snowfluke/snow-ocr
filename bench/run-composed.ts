// Runs Paddle's document pipeline (orientation, layout, tables, formulas,
// assembly) with a chosen text detector and line recognizer, so one stage can
// be compared at a time while every other stage stays the same. Results go to
// bench/cache/<candidate>/ in the format of bench/run-engine.ts.
//
// Usage: bun bench/run-composed.ts <candidate> [every-nth-page]
//
// Debt: the seam is PaddleOcrService's private readDocumentText (ppu-paddle-ocr
// 6.9.0, pinned) and an internal module path. It holds for this measurement
// only; an exported text-source option upstream would replace it.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";
import { toReadingOrder } from "../node_modules/ppu-paddle-ocr/core/document/rtl.js";
import { cacheKey, loadBench, pageImage } from "./load-cache.ts";
import { PADDLE_BOX_PADDING, paddleBoxOf } from "../src/engines/indra-assist.ts";

type Box = { x: number; y: number; width: number; height: number };
type Item = { text: string; box: Box; confidence: number };
type Detector = "paddle" | "indra";
type Recognizer = "paddle" | "indra";
type Stages = { formulas?: boolean; orientation?: boolean; textlineOrientation?: boolean };
type Candidate = { preset: "v6-tiny" | "v6-small" | "v6-medium"; detector: Detector; recognizer: Recognizer; spaceRecovery: boolean; stages?: Stages; layout?: "v4" };

// Every detector and recognizer candidate runs with formula reading off: it
// is 60% of Paddle's CPU and the same for all of them, so they are compared
// with c-noformula, not with the full pipeline.
const NF = { formulas: false } as const;
const CANDIDATES: Record<string, Candidate> = {
  "c-pdet-prec": { preset: "v6-small", detector: "paddle", recognizer: "paddle", spaceRecovery: false },
  "c-noformula": { preset: "v6-small", detector: "paddle", recognizer: "paddle", spaceRecovery: false, stages: NF },
  "c-pdet-irec": { preset: "v6-small", detector: "paddle", recognizer: "indra", spaceRecovery: false, stages: NF },
  "c-idet-prec": { preset: "v6-small", detector: "indra", recognizer: "paddle", spaceRecovery: false, stages: NF },
  "c-idet-irec": { preset: "v6-small", detector: "indra", recognizer: "indra", spaceRecovery: false, stages: NF },
  "c-space": { preset: "v6-small", detector: "paddle", recognizer: "paddle", spaceRecovery: true, stages: NF },
  "c-notextline": { preset: "v6-small", detector: "paddle", recognizer: "paddle", spaceRecovery: false, stages: { ...NF, textlineOrientation: false } },
  "c-tiny": { preset: "v6-tiny", detector: "paddle", recognizer: "paddle", spaceRecovery: false, stages: NF },
  "c-medium": { preset: "v6-medium", detector: "paddle", recognizer: "paddle", spaceRecovery: false, stages: NF },
  // Combinations of the stage winners: Indra detection, Paddle recognition, no line orientation.
  "c-combo-nf": { preset: "v6-small", detector: "indra", recognizer: "paddle", spaceRecovery: false, stages: { ...NF, textlineOrientation: false } },
  "c-combo-medium-nf": { preset: "v6-medium", detector: "indra", recognizer: "paddle", spaceRecovery: false, stages: { ...NF, textlineOrientation: false } },
  "c-combo": { preset: "v6-small", detector: "indra", recognizer: "paddle", spaceRecovery: false, stages: { textlineOrientation: false } },
  // The shipped configuration with PP-DocLayoutV4 (ppu-paddle-ocr 6.9.0) in place of V3.
  "c-combo-v4": { preset: "v6-small", detector: "indra", recognizer: "paddle", spaceRecovery: false, stages: { textlineOrientation: false }, layout: "v4" },
};

// Box conversion between the engines: the measured padding lives in src.
const PAD = PADDLE_BOX_PADDING;
const PADDLE_HEIGHT = 1 + PAD.top + PAD.bottom;
const tighten = (b: Box): [number, number, number, number] => {
  const h = b.height / PADDLE_HEIGHT;
  return [b.x + PAD.left * h, b.y + PAD.top * h, b.x + b.width - PAD.right * h, b.y + b.height - PAD.bottom * h];
};
const loosen = paddleBoxOf;
const holdsCentre = (outer: Box, inner: Box) => {
  const cx = inner.x + inner.width / 2, cy = inner.y + inner.height / 2;
  return cx >= outer.x && cx <= outer.x + outer.width && cy >= outer.y && cy <= outer.y + outer.height;
};

const name = process.argv[2];
const every = Number(process.argv[3] ?? 1);
const cand = CANDIDATES[name];
if (!cand) throw new Error(`unknown candidate ${name}; one of ${Object.keys(CANDIDATES).join(", ")}`);

// The medium models are 59 and 73 MiB; ppu-paddle-ocr's own download timed
// out on them here, so they are read from bench/data/models (fetched with curl
// from the same model repository).
const MODELS = path.join(import.meta.dir, "data/models");
// PP-DocLayoutV4 (134 MB) is read from there too, fetched with curl from LAYOUT_V4_MODEL_URL.
const textModel =
  cand.preset === "v6-medium"
    ? { detection: path.join(MODELS, "PP-OCRv6_medium_det.ort"), recognition: path.join(MODELS, "PP-OCRv6_medium_rec.ort"), charactersDictionary: path.join(MODELS, "ppocrv6_dict.txt") }
    : MODEL_PRESETS[cand.preset];
const model = cand.layout === "v4" ? { ...textModel, layout: path.join(MODELS, "PP-DocLayoutV4.onnx") } : textModel;
const paddle = new PaddleOcrService({
  model,
  document: { enabled: true },
  // RecognitionOptions types charactersDictionary as required, but the service fills it from the preset.
  ...(cand.spaceRecovery ? { recognition: { spaceRecovery: true } as never } : {}),
});
await paddle.initialize();
const indra = cand.detector === "indra" || cand.recognizer === "indra" ? new IndraOcrService() : null;
await indra?.initialize();

// The seam: same signature and filtering as PaddleOcrService.readDocumentText
// with no extra scripts.
const svc = paddle as unknown as {
  detector: { run(c: unknown): Promise<Box[]> };
  recognitor: { run(c: unknown, boxes: Box[], dict: unknown, strategy: string, o: unknown, hooks: unknown): Promise<Item[]> };
  options: { recognition?: { charactersDictionary?: unknown } };
  readDocumentText: (canvas: { width: number; height: number }, known: readonly Item[], hooks: unknown) => Promise<Item[]>;
};
svc.readDocumentText = async (canvas, known, hooks) => {
  const detected: Box[] =
    cand.detector === "paddle"
      ? await svc.detector.run(canvas)
      : (await indra!.detect(canvas as never)).map((b) => loosen(b, canvas.width, canvas.height));
  const boxes = detected.filter((box) => !known.some((k) => holdsCentre(box, k.box) || holdsCentre(k.box, box)));
  if (cand.recognizer === "paddle") {
    const read = await svc.recognitor.run(canvas, boxes, svc.options.recognition?.charactersDictionary, "per-box", undefined, hooks);
    return read.map((i) => ({ ...i, text: toReadingOrder(i.text) }));
  }
  const lines = await indra!.recognize(canvas as never, boxes.map(tighten));
  return lines.flatMap((l, i) => (l.text.trim() ? [{ text: l.text, box: boxes[i], confidence: l.conf }] : []));
};

const { items } = await loadBench();
const outDir = path.join(import.meta.dir, "cache", name);
await mkdir(outDir, { recursive: true });
let n = 0;
for (const [i, it] of items.entries()) {
  if (i % every !== 0) continue;
  const file = path.join(outDir, `${cacheKey(it.id)}.json`);
  if (existsSync(file)) continue;
  const bytes = await readFile(pageImage(it.input.src));
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const t = performance.now();
  const cpu = process.cpuUsage();
  let result: unknown = null, error: string | null = null;
  try {
    result = await paddle.recognizeDocument(ab, cand.stages);
  } catch (e) {
    error = String((e as Error)?.stack ?? e);
  }
  const ms = performance.now() - t;
  const used = process.cpuUsage(cpu);
  const cpuMs = Math.round((used.user + used.system) / 1000);
  await writeFile(file, JSON.stringify({ id: it.id, ms, cpuMs, error, result }));
  process.stderr.write(`${name} ${++n} ${Math.round(ms)}ms cpu ${cpuMs}ms ${error ? "ERROR " + error.slice(0, 200) : ""}\n`);
}
await paddle.destroy();
await indra?.destroy();
