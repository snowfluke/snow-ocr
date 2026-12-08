// Runs one source engine over the benchmark images in this process and caches
// its full page result to bench/cache/<engine>/<id>.json, so fusion can be
// tuned offline without re-running OCR. One engine per process keeps peak
// memory inside an 8 GB machine.
import { mkdir, readFile, writeFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

type EngineId = "indra" | "indra_2x" | "ocria" | "ocria_rec" | "paddle_small_doc" | "paddle_medium_doc" | "paddle_doc";
type Runner = { convert(bytes: ArrayBuffer): Promise<unknown>; destroy(): Promise<void> };

const ROOT = path.resolve(import.meta.dir, "..");
import { cacheKey, pageImage, imageTag } from "./load-cache.ts";
const engine = process.argv[2] as EngineId;
const only = process.argv[3]; // optional id substring filter

async function open(id: EngineId): Promise<Runner> {
  if (id === "indra") {
    const { IndraOcrService } = await import("ppu-indra-ocr");
    const s = new IndraOcrService();
    await s.initialize();
    return { convert: (b) => s.convert(b), destroy: () => s.destroy() };
  }
  if (id === "indra_2x") {
    // Same engine on the page drawn at twice its size; boxes stay in 2x pixels.
    const { IndraOcrService } = await import("ppu-indra-ocr");
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const s = new IndraOcrService();
    await s.initialize();
    return {
      convert: async (b) => {
        const img = await loadImage(Buffer.from(b));
        const canvas = createCanvas(img.width * 2, img.height * 2);
        const ctx = canvas.getContext("2d");
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(img, 0, 0, img.width * 2, img.height * 2);
        return s.convert(canvas as never);
      },
      destroy: () => s.destroy(),
    };
  }
  if (id === "ocria_rec") {
    // OCR stage only, without LayoutNet: the lines fusion needs, in image pixels.
    const { OcriaNanoService } = await import("ppu-ocria-nano");
    const s = new OcriaNanoService({ layout: false });
    await s.initialize();
    return { convert: async (b) => ({ lines: await s.recognize(b) }), destroy: () => s.destroy() };
  }
  if (id === "ocria") {
    const { OcriaNanoService } = await import("ppu-ocria-nano");
    const s = new OcriaNanoService();
    await s.initialize();
    return {
      convert: async (b) => {
        const p: any = await s.convert(b);
        const { parsed, ...rest } = p; // parsed is LiteParse's internal state; large and not needed
        return rest;
      },
      destroy: () => s.destroy(),
    };
  }
  const { PaddleOcrService, MODEL_PRESETS } = await import("ppu-paddle-ocr");
  const preset = { paddle_doc: "v6-tiny", paddle_small_doc: "v6-small", paddle_medium_doc: "v6-medium" }[id] as
    | "v6-tiny"
    | "v6-small"
    | "v6-medium";
  if (!preset) throw new Error(`unknown engine ${id}`);
  const s = new PaddleOcrService({ model: MODEL_PRESETS[preset], document: { enabled: true } });
  await s.initialize();
  return { convert: (b) => s.recognizeDocument(b), destroy: () => s.destroy() };
}

const bench = JSON.parse(await readFile(path.join(ROOT, "bench", process.env.BENCH ?? "data/benchmars-ocr.en.json"), "utf8"));
const items: { id: string; input: { src: string } }[] = bench.samples.items.filter(
  (it: { id: string }) => !only || it.id.includes(only),
);
const outDir = path.join(ROOT, "bench/cache", engine + imageTag);
await mkdir(outDir, { recursive: true });

let peakRss = 0;
const sampler = setInterval(() => (peakRss = Math.max(peakRss, process.memoryUsage.rss())), 250);
const t0 = performance.now();
const runner = await open(engine);
const initMs = performance.now() - t0;
const times: number[] = [];
for (const it of items) {
  const file = path.join(outDir, `${cacheKey(it.id)}.json`);
  if (existsSync(file)) continue;
  const bytes = await readFile(pageImage(it.input.src));
  const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const t = performance.now();
  let result: unknown, error: string | null = null;
  try {
    result = await runner.convert(ab);
  } catch (e) {
    error = String((e as Error)?.stack ?? e);
  }
  const ms = performance.now() - t;
  times.push(ms);
  await writeFile(file, JSON.stringify({ id: it.id, ms, error, result }));
  process.stderr.write(`${engine} ${times.length}/${items.length} ${ms.toFixed(0)}ms ${error ? "ERROR" : ""}\n`);
}
await runner.destroy();
clearInterval(sampler);
const sorted = [...times].sort((a, b) => a - b);
const summary = {
  engine,
  pages: times.length,
  initMs,
  p50: sorted[Math.floor(sorted.length / 2)] ?? null,
  meanMs: times.reduce((a, b) => a + b, 0) / (times.length || 1),
  peakRssMiB: peakRss / 2 ** 20,
};
await writeFile(path.join(outDir, `_summary-${Date.now()}.json`), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary));
