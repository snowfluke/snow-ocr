// Page-orientation accuracy of Paddle's PP-LCNet_x1_0_doc_ori and Indra's
// orient model: every Benchmars page turned 0, 90, 180 and 270 degrees
// clockwise, then classified. The benchmark itself has no turned pages, so
// word F1 cannot rank this stage.
// Usage: bun bench/orientation-test.ts
// (throwaway measurement script; reaches Paddle's classifier through an
// internal field of ppu-paddle-ocr 6.8.0)
import path from "node:path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";
import { loadBench, pageImage } from "./load-cache.ts";

/** The page turned `deg` degrees clockwise. */
function turned(img: Awaited<ReturnType<typeof loadImage>>, deg: number): Canvas {
  const side = deg % 180 !== 0;
  const c = createCanvas(side ? img.height : img.width, side ? img.width : img.height);
  const ctx = c.getContext("2d");
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((deg * Math.PI) / 180);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return c;
}

const paddle = new PaddleOcrService({
  model: MODEL_PRESETS["v6-small"],
  document: { enabled: true, formulas: false, tables: false, textlineOrientation: false },
});
await paddle.initialize();
const classifier = (paddle as unknown as { document: { pipeline: { stages: { orientation: { classify(c: unknown): Promise<{ turn: number }> } } } } }).document.pipeline.stages.orientation;
const indra = new IndraOcrService();
await indra.initialize();

const { items } = await loadBench();
const right = { paddle: 0, indra: 0 };
const cpu = { paddle: 0, indra: 0 };
const confusion: Record<string, number> = {};
let n = 0;
for (const it of items) {
  const img = await loadImage(pageImage(it.input.src));
  for (const deg of [0, 90, 180, 270]) {
    const c = turned(img, deg);
    let t = process.cpuUsage();
    // Paddle: degrees counter-clockwise that make the page upright.
    const p = (await classifier.classify(c)).turn;
    let d = process.cpuUsage(t);
    cpu.paddle += (d.user + d.system) / 1000;
    t = process.cpuUsage();
    // Indra: quarter turns clockwise that make the page upright (4 = vertical writing).
    const q = (await indra.orient(c as never)).turns;
    d = process.cpuUsage(t);
    cpu.indra += (d.user + d.system) / 1000;
    const pOk = p === deg;
    const iOk = q !== 4 && (q * 90) % 360 === (360 - deg) % 360;
    right.paddle += +pOk;
    right.indra += +iOk;
    confusion[`${deg} paddle=${p} indra=${q}`] = (confusion[`${deg} paddle=${p} indra=${q}`] ?? 0) + 1;
    n++;
  }
}
await paddle.destroy();
await indra.destroy();
console.log(JSON.stringify({
  turnedPages: n,
  accuracy: { paddle: +(right.paddle / n).toFixed(4), indra: +(right.indra / n).toFixed(4) },
  cpuMsPerPage: { paddle: Math.round(cpu.paddle / n), indra: Math.round(cpu.indra / n) },
  outcomes: confusion,
}, null, 1));
