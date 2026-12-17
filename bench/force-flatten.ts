// Experiment: flatten every page of a set with ArbDR whatever its bend (flatLimitDegrees 0), as
// src/read/page-curl.ts would if its rule let every page through (a landscape page is turned a
// quarter to portrait and back). Saves the flattened pages, a set file that reads them, and per
// page ArbDR's bend and where it found the page in the photo: `coverage` is the share of the photo
// inside the flattened page's corners mapped back, `angle` the turn of its top edge in degrees.
// Usage: BENCH=<set> IMG=<dir> FLAT_OUT=<name> [SHARD=k/n] bun bench/force-flatten.ts
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage, type Canvas } from "@napi-rs/canvas";
import type { UnwarpResult } from "ppu-paddle-ocr";
import { openPaddle } from "../src/engines/paddle.ts";
import { uprightQuarter } from "../src/engines/indra.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const EXTENSION = /\.[^.]+$/;
const name = process.env.FLAT_OUT;
if (!name) throw new Error("set FLAT_OUT");
const outDir = path.join(import.meta.dir, "data", name);
await mkdir(outDir, { recursive: true });
const paddle = await openPaddle({ executionProviders: ["cpu"], intraOpNumThreads: 2, interOpNumThreads: 1 } as never, null, { method: "arbdr", flatLimitDegrees: 0, skipLandscape: true });

type Geometry = { id: string; status: string; landscape: boolean; bend: number | null; coverage: number | null; angle: number | null };

/** Share of the photo inside the quadrilateral, and the turn of its first edge in degrees. */
function placement(corners: { x: number; y: number }[], width: number, height: number): { coverage: number; angle: number } {
  let twice = 0;
  for (let i = 0; i < corners.length; i++) {
    const a = corners[i], b = corners[(i + 1) % corners.length];
    twice += a.x * b.y - b.x * a.y;
  }
  const [p, q] = corners;
  return { coverage: Math.abs(twice) / 2 / (width * height), angle: (Math.atan2(q.y - p.y, q.x - p.x) * 180) / Math.PI };
}

const { items } = await loadBench();
const out = [];
const geometry: Geometry[] = [];
for (const it of items) {
  const img = await loadImage(await readFile(pageImage(it.input.src)));
  const photo = createCanvas(img.width, img.height);
  photo.getContext("2d").drawImage(img, 0, 0);
  const landscape = photo.width > photo.height;
  const given = landscape ? uprightQuarter(photo, 90) : photo;
  const r: UnwarpResult = await paddle.unwarp(given as never);
  let flat = r.canvas as unknown as Canvas;
  let place: { coverage: number; angle: number } | null = null;
  if (r.status === "unwarped") {
    const { width: w, height: h } = flat;
    const corners = [[0, 0], [w - 1, 0], [w - 1, h - 1], [0, h - 1]].map(([x, y]) => r.mapping.pointToSource(x, y));
    place = placement(corners, given.width, given.height);
    if (landscape) flat = uprightQuarter(flat, 270);
  }
  const src = path.basename(it.input.src).replace(EXTENSION, ".png");
  await writeFile(path.join(outDir, src), await flat.encode("png"));
  geometry.push({ id: it.id, status: r.status === "unwarped" ? "unwarped" : r.reason, landscape, bend: r.distortion, coverage: place?.coverage ?? null, angle: place?.angle ?? null });
  console.log(`${r.status} bend ${r.distortion?.toFixed(2)} coverage ${place?.coverage.toFixed(2)} angle ${place?.angle.toFixed(1)} ${it.id.slice(0, 50)}`);
  out.push({ ...it, input: { src } });
}
await writeFile(path.join(import.meta.dir, "data", `${name}.en.json`), JSON.stringify({ samples: { items: out }, models: [] }));
await writeFile(path.join(import.meta.dir, "data", `${name}.geometry.json`), JSON.stringify(geometry));
