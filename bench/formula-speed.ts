// pix2text-mfr decoders compared on the 315 display formulas of
// bench/formula-test.ts: ppu-paddle-ocr's own decoding and snow-ocr's int8
// cached decoder (src/engines/formula-decoder.ts). Reports edit distance to the reference
// (lower is better), readings identical to ppu's, and CPU ms per formula.
// Usage: THREADS=1 bun bench/formula-speed.ts
// ENC_EP=cuda compares the int8 encoder on the CPU and on that provider (the decoder stays on the CPU).
// (throwaway measurement script)
import path from "node:path";
import * as ort from "onnxruntime-node";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";
import { installFormulaDecoder } from "../src/engines/formula-decoder.ts";

type Det = { category_type: string; poly: number[]; ignore?: boolean; latex?: string };
type OmniPage = { layout_dets: Det[]; page_info: { image_path: string } };
type Box = { x: number; y: number; width: number; height: number };
const DIR = path.join(import.meta.dir, "data/omnidocbench");
const all: OmniPage[] = await Bun.file(path.join(DIR, "OmniDocBench.json")).json();
const sample: { formula_pages: string[] } = await Bun.file(path.join(DIR, "sample.json")).json();
const DROP = /\\(left|right|mathrm|mathbf|boldsymbol|bf|rm|text|operatorname\*?|displaystyle|textstyle|quad|qquad|,|;|!| )/g;
const norm = (t: string) => t.replace(/^\s*\$+|\$+\s*$/g, "").replace(DROP, "").replace(/\s+/g, "").replaceAll("{", "").replaceAll("}", "");
function lev(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur.push(Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)));
    prev = cur;
  }
  return prev[b.length];
}
const ned = (a: string, b: string) => (Math.max(a.length, b.length) ? lev(a, b) / Math.max(a.length, b.length) : 0);

const crops: { canvas: Canvas; box: Box; ref: string }[] = [];
for (const p of all.filter((p) => sample.formula_pages.includes(p.page_info.image_path))) {
  const img = await loadImage(path.join(DIR, "img", path.basename(p.page_info.image_path)));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  for (const d of p.layout_dets) {
    if (d.category_type !== "equation_isolated" || d.ignore || !d.latex) continue;
    const xs = d.poly.filter((_, i) => i % 2 === 0), ys = d.poly.filter((_, i) => i % 2 === 1);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    crops.push({ canvas, box: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }, ref: norm(d.latex) });
  }
}
const threads = Number(process.env.THREADS ?? 1);
const session = { executionProviders: ["cpu"], intraOpNumThreads: threads, interOpNumThreads: 1 };
const encoderEp = process.env.ENC_EP;
/** Encoder providers per variant; null is ppu-paddle-ocr's own decoding. */
// ppu's own decoding takes about 4.8 CPU s a formula, so the provider comparison leaves it out.
const variants: Record<string, string[] | null> = encoderEp ? { int8: ["cpu"], [`int8-${encoderEp}`]: [encoderEp] } : { ppu: null, int8: ["cpu"] };
const readings: Record<string, string[]> = {};
for (const [name, encoderEps] of Object.entries(variants)) {
  const paddle = new PaddleOcrService({ model: MODEL_PRESETS["v6-small"], document: { enabled: true, tables: false, orientation: false, textlineOrientation: false }, session });
  await paddle.initialize();
  const mfr = (paddle as unknown as { document: { pipeline: { stages: { formulas: { run(c: unknown, b: Box): Promise<{ latex: string }> } } } } }).document.pipeline.stages.formulas;
  const release = encoderEps
    ? await installFormulaDecoder(mfr, session, (file) => ort.InferenceSession.create(file, { ...session, executionProviders: encoderEps }))
    : async () => {};
  await mfr.run(crops[0].canvas, crops[0].box); // warm-up
  const out: string[] = [];
  const t = process.cpuUsage(), w = performance.now();
  for (const c of crops) out.push((await mfr.run(c.canvas, c.box)).latex);
  const d = process.cpuUsage(t), wall = performance.now() - w;
  readings[name] = out;
  const meanNed = crops.reduce((s, c, i) => s + ned(norm(out[i]), c.ref), 0) / crops.length;
  const same = readings.ppu ? out.filter((r, i) => r === readings.ppu[i]).length : crops.length;
  const sameInt8 = readings.int8 ? out.filter((r, i) => r === readings.int8[i]).length : crops.length;
  console.log(`${name.padEnd(10)} formulas ${crops.length}  NED ${meanNed.toFixed(4)}  identical to ppu ${same}  to int8 ${sameInt8}  empty ${out.filter((r) => !norm(r)).length}  CPU ${Math.round((d.user + d.system) / 1000 / crops.length)} ms/formula  wall ${Math.round(wall / crops.length)} ms/formula`);
  await release();
  await paddle.destroy();
}
