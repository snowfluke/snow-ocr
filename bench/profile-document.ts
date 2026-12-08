// Time and memory of one document-mode worker, per engine, on a fixed sample
// of the Benchmars pages (every 7th page). Runs alone in one process with the
// thread count of a single worker, so the numbers are not shared with a pool.
// Usage: bun bench/profile-document.ts [label]
// WITH_OCRIA=1 also runs ppu-ocria-nano on each page, as document mode did
// before it was removed, to measure what that reader cost.
import path from "node:path";
import { loadImage, createCanvas } from "@napi-rs/canvas";
import { OcriaNanoService } from "ppu-ocria-nano";
import { deviceProfile } from "../src/device/profile.ts";
import { sessionSettings } from "../src/engines/session.ts";
import { closeEngines, openEngines, readPage } from "../src/read/page-reader.ts";
import { loadBench, pageImage } from "./load-cache.ts";

const label = process.argv[2] ?? "current";
const { items } = await loadBench();
const sample = items.filter((_, i) => i % 7 === 0);

let peak = 0;
const sampler = setInterval(() => (peak = Math.max(peak, process.memoryUsage.rss())), 100);
const mib = (b: number) => Math.round(b / 2 ** 20);

const rssStart = process.memoryUsage.rss();
const t0 = performance.now();
const device = deviceProfile("document", { gpu: false, workers: 1 });
const engines = await openEngines("document", { ...sessionSettings(device), onSessionFallback: () => {} }, null);
const ocria = process.env.WITH_OCRIA ? new OcriaNanoService({ layout: false, session: sessionSettings(device) }) : null;
await ocria?.initialize();
const initMs = Math.round(performance.now() - t0);
const rssAfterInit = process.memoryUsage.rss();

const sums: Record<string, number> = {};
const totals: number[] = [];
for (const it of sample) {
  const img = await loadImage(pageImage(it.input.src));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  const page = await readPage(engines, canvas);
  if (ocria) {
    const t = performance.now();
    await ocria.recognize(canvas as never);
    page.timings.ocria = Math.round(performance.now() - t);
    page.timings.total += page.timings.ocria;
  }
  for (const [k, v] of Object.entries(page.timings)) sums[k] = (sums[k] ?? 0) + v;
  totals.push(page.timings.total);
  process.stderr.write(`${totals.length}/${sample.length} ${page.timings.total} ms ${page.source}\n`);
}
await closeEngines(engines);
await ocria?.destroy();
clearInterval(sampler);

const sorted = [...totals].sort((a, b) => a - b);
console.log(JSON.stringify({
  label,
  pages: sample.length,
  threads: device.threadsPerWorker,
  initMs,
  rssStartMiB: mib(rssStart),
  rssAfterInitMiB: mib(rssAfterInit),
  peakRssMiB: mib(peak),
  pageMsP50: sorted[sorted.length >> 1],
  pageMsMean: Math.round(totals.reduce((a, b) => a + b, 0) / totals.length),
  msPerPageByStage: Object.fromEntries(Object.entries(sums).map(([k, v]) => [k, Math.round(v / sample.length)])),
}, null, 1));
