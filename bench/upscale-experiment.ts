// Experiment: does a 2x upscale help Indra on pages with tiny print?
// Prints the median Indra line height at 1x, then F1 and time at 1x and 2x.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { loadBench, pageImage } from "./load-cache.ts";
import { scorePage } from "./benchmars-score.ts";

const filter = process.argv[2] ?? "newspaper";
const { items } = await loadBench();
const svc = new IndraOcrService();
await svc.initialize();
for (const it of items.filter((i) => i.id.includes(filter))) {
  const bytes = await readFile(pageImage(it.input.src));
  const img = await loadImage(bytes);
  const row: string[] = [it.id.slice(0, 34).padEnd(34), `${img.width}x${img.height}`];
  for (const scale of [1, 2]) {
    const canvas = createCanvas(img.width * scale, img.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(img, 0, 0, img.width * scale, img.height * scale);
    const t = performance.now();
    const page = await svc.convert(canvas as never);
    const ms = performance.now() - t;
    const h = page.lines.map((l) => l.box[3] - l.box[1]).sort((a, b) => a - b);
    const s = scorePage(page.markdown ?? "", it.reference, it.reference_extra)!;
    row.push(`${scale}x medH ${(h[h.length >> 1] / scale).toFixed(1)} F1 ${s.f1.toFixed(3)} R ${s.recall.toFixed(2)} ${ms.toFixed(0)}ms`);
  }
  console.log(row.join(" | "));
}
await svc.destroy();
