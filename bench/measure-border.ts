// Experiment: borderContrast (src/read/page-curl.ts) of every page of a set, as given.
// Usage: BENCH=<set> IMG=<dir> BORDER_OUT=<file> bun bench/measure-border.ts
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { borderContrast } from "../src/read/page-curl.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const out = process.env.BORDER_OUT;
if (!out) throw new Error("set BORDER_OUT");
const { items } = await loadBench();
const rows = [];
for (const it of items) {
  const img = await loadImage(await readFile(pageImage(it.input.src)));
  const c = createCanvas(img.width, img.height);
  c.getContext("2d").drawImage(img, 0, 0);
  rows.push({ id: it.id, border: borderContrast(c) });
}
await writeFile(path.join(import.meta.dir, out), JSON.stringify(rows));
console.log(`${rows.length} pages -> ${out}`);
