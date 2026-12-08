// Saves, per page, what snow-ocr read line by line, so fusion rules can be
// tried offline: the final blocks (kind, role, each line's segments and box)
// and Indra's own lines with confidence. A fused line whose text equals its
// Indra partner and whose confidence is at least KEEP_INDRA_MIN_CONFIDENCE
// kept Indra's reading; Paddle's recognizer read the others.
// Output: bench/out/lines<imageTag>/<cache key>.json
// Usage: bun bench/dump-lines.ts   (THREADS=n, SHARD=k/n to split the pages
// over processes, IMG=data/img-orig for the originals; CPU only)
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { deviceProfile } from "../src/device/profile.ts";
import { indraPlacedLines } from "../src/engines/indra.ts";
import { sessionSettings } from "../src/engines/session.ts";
import { closeEngines, openEngines, readPage } from "../src/read/page-reader.ts";
import { cacheKey, imageTag, loadBench, pageImage } from "./load-cache.ts";

const [shard, shards] = (process.env.SHARD ?? "0/1").split("/").map(Number);
const threads = Number(process.env.THREADS ?? 4);
const session = { ...sessionSettings(deviceProfile("document", { gpu: false, workers: 1 })), intraOpNumThreads: threads, onSessionFallback: () => {} };
const engines = await openEngines("document", session, null);
if (engines.mode !== "document") throw new Error("document mode expected");
const outDir = path.join(import.meta.dir, "out", `lines${imageTag}`);
await mkdir(outDir, { recursive: true });

const { items } = await loadBench();
for (const [i, it] of items.entries()) {
  if (i % shards !== shard) continue;
  const img = await loadImage(pageImage(it.input.src));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  const page = await readPage(engines, canvas);
  // Indra's lines on the image as given; on a page snow-ocr straightened or
  // turned they are on another frame, so they are left out (indraPlacedLines
  // returns none for a turned or tilted page).
  const indra = page.rotation === 0 ? indraPlacedLines(await engines.indra.convert(canvas as never)) : [];
  await writeFile(path.join(outDir, `${cacheKey(it.id)}.json`), JSON.stringify({ id: it.id, source: page.source, rotation: page.rotation, markdown: page.markdown, blocks: page.blocks, indra }));
  process.stderr.write(".");
}
await closeEngines(engines);
console.error(`\nshard ${shard}/${shards} done`);
