// Reads the 40 OmniDocBench table pages of bench/data/omnidocbench/sample.json
// with one table reader and saves the HTML tables it outputs, for
// bench/table-teds.py. Readers: paddle (SLANet_plus), paddle-accurate
// (SLANeXt_wired + RT-DETR-L cells), indra (its table models).
// Usage: bun bench/run-tables.ts <paddle|paddle-accurate|indra>
// (throwaway measurement script)
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { MODEL_PRESETS, PaddleOcrService } from "ppu-paddle-ocr";

const reader = process.argv[2] as "paddle" | "paddle-accurate" | "indra";
if (!["paddle", "paddle-accurate", "indra"].includes(reader)) throw new Error("reader: paddle | paddle-accurate | indra");
const DIR = path.join(import.meta.dir, "data/omnidocbench");
const sample: { table_pages: string[] } = await Bun.file(path.join(DIR, "sample.json")).json();
const TABLE = /<table[\s\S]*?<\/table>/g;

let read: (c: unknown) => Promise<{ tables: string[] }>;
let stop: () => Promise<void>;
if (reader === "indra") {
  const s = new IndraOcrService();
  await s.initialize();
  read = async (c) => ({ tables: ((await s.convert(c as never)).markdown ?? "").match(TABLE) ?? [] });
  stop = () => s.destroy();
} else {
  const tables = reader === "paddle" ? true : ("accurate" as const);
  const s = new PaddleOcrService({ model: MODEL_PRESETS["v6-small"], document: { enabled: true, tables, formulas: false, textlineOrientation: false } });
  await s.initialize();
  read = async (c) => ({ tables: (await s.recognizeDocument(c as never)).blocks.flatMap((b) => (b.type === "table" ? [b.html] : [])) });
  stop = () => s.destroy();
}

const out: Record<string, { tables: string[]; cpuMs: number }> = {};
for (const name of sample.table_pages) {
  const img = await loadImage(path.join(DIR, "img", path.basename(name)));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  const t = process.cpuUsage();
  const r = await read(canvas);
  const d = process.cpuUsage(t);
  out[name] = { tables: r.tables, cpuMs: Math.round((d.user + d.system) / 1000) };
  process.stderr.write(`${reader} ${Object.keys(out).length}/${sample.table_pages.length} tables ${r.tables.length}\n`);
}
await stop();
await mkdir(path.join(import.meta.dir, "cache"), { recursive: true });
await Bun.write(path.join(import.meta.dir, "cache", `omni-tables-${reader}.json`), JSON.stringify(out));
