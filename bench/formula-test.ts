// Display-formula reading: pix2text-mfr (Paddle's formula stage) against
// Indra's math reader, on the display formulas of 40 English OmniDocBench
// pages (bench/data/omnidocbench/sample.json, none of them Benchmars pages).
// Both readers get the annotated formula box. Score: edit distance between
// normalized LaTeX strings over the longer length (OmniDocBench-style NED),
// lower is better. Benchmars cannot rank this stage: its references leave
// display formulas out.
// Usage: bun bench/formula-test.ts
// (throwaway measurement script; reaches Paddle's formula reader through an
// internal field of ppu-paddle-ocr 6.8.0)
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";

type Det = { category_type: string; poly: number[]; ignore?: boolean; latex?: string };
type OmniPage = { layout_dets: Det[]; page_info: { image_path: string } };

const DIR = path.join(import.meta.dir, "data/omnidocbench");
const all: OmniPage[] = await Bun.file(path.join(DIR, "OmniDocBench.json")).json();
const sample: { formula_pages: string[] } = await Bun.file(path.join(DIR, "sample.json")).json();
const pages = all.filter((p) => sample.formula_pages.includes(p.page_info.image_path));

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

const paddle = new PaddleOcrService({ model: MODEL_PRESETS["v6-small"], document: { enabled: true, tables: false, orientation: false, textlineOrientation: false } });
await paddle.initialize();
const mfr = (paddle as unknown as { document: { pipeline: { stages: { formulas: { run(c: unknown, b: { x: number; y: number; width: number; height: number }): Promise<{ latex: string }> } } } } }).document.pipeline.stages.formulas;
const indra = new IndraOcrService();
await indra.initialize();

const sum = { paddle: 0, indra: 0 }, cpu = { paddle: 0, indra: 0 }, empty = { paddle: 0, indra: 0 };
let n = 0;
const cpuOf = async <T>(f: () => Promise<T>, key: "paddle" | "indra") => {
  const t = process.cpuUsage();
  const v = await f();
  const d = process.cpuUsage(t);
  cpu[key] += (d.user + d.system) / 1000;
  return v;
};
for (const p of pages) {
  const img = await loadImage(path.join(DIR, "img", path.basename(p.page_info.image_path)));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  for (const d of p.layout_dets) {
    if (d.category_type !== "equation_isolated" || d.ignore || !d.latex) continue;
    const xs = d.poly.filter((_, i) => i % 2 === 0), ys = d.poly.filter((_, i) => i % 2 === 1);
    const [x0, y0, x1, y1] = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
    const ref = norm(d.latex);
    const a = (await cpuOf(() => mfr.run(canvas, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }), "paddle")).latex;
    const b = (await cpuOf(() => indra.readMath(canvas as never, [[x0, y0, x1, y1]]), "indra"))[0]?.text ?? "";
    sum.paddle += ned(norm(a), ref);
    sum.indra += ned(norm(b), ref);
    empty.paddle += +!norm(a);
    empty.indra += +!norm(b);
    n++;
  }
}
await paddle.destroy();
await indra.destroy();
console.log(JSON.stringify({
  formulas: n,
  pages: pages.length,
  meanNed: { paddle: +(sum.paddle / n).toFixed(4), indra: +(sum.indra / n).toFixed(4) },
  emptyReadings: empty,
  cpuMsPerFormula: { paddle: Math.round(cpu.paddle / n), indra: Math.round(cpu.indra / n) },
}, null, 1));
