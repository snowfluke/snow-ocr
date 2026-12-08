// Experiment: per-page time of each engine with a given ONNX execution
// provider list, on a few pages. Usage: bun bench/provider-experiment.ts coreml
import { readFile } from "node:fs/promises";
import path from "node:path";
import { IndraOcrService } from "ppu-indra-ocr";
import { OcriaNanoService } from "ppu-ocria-nano";
import { PaddleOcrService, MODEL_PRESETS } from "ppu-paddle-ocr";
import { loadBench, pageImage } from "./load-cache.ts";

const provider = process.argv[2] ?? "cpu";
const session = { executionProviders: provider === "cpu" ? ["cpu"] : [provider, "cpu"], onSessionFallback: (e: unknown) => console.log("fallback", String(e).slice(0, 120)) };
const { items } = await loadBench();
const pages = await Promise.all(
  items.slice(0, 3).map(async (it) => {
    const b = await readFile(pageImage(it.input.src));
    return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
  }),
);
async function time(name: string, init: () => Promise<{ run: (b: ArrayBuffer) => Promise<unknown>; stop: () => Promise<void> }>) {
  const t0 = performance.now();
  const e = await init();
  const initMs = performance.now() - t0;
  await e.run(pages[0]); // warm-up
  const ms: number[] = [];
  for (const p of pages) { const t = performance.now(); await e.run(p); ms.push(performance.now() - t); }
  await e.stop();
  console.log(`${provider} ${name.padEnd(10)} init ${initMs.toFixed(0)}ms pages ${ms.map((x) => x.toFixed(0)).join(" ")}ms`);
}
await time("indra", async () => { const s = new IndraOcrService({ session }); await s.initialize(); return { run: (b) => s.convert(b), stop: () => s.destroy() }; });
await time("ocria", async () => { const s = new OcriaNanoService({ session }); await s.initialize(); return { run: (b) => s.convert(b), stop: () => s.destroy() }; });
await time("paddle_doc", async () => { const s = new PaddleOcrService({ model: MODEL_PRESETS["v6-small"], document: { enabled: true }, session }); await s.initialize(); return { run: (b) => s.recognizeDocument(b), stop: () => s.destroy() }; });
