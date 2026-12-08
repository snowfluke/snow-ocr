// Collects Indra's per-page features on the flat Benchmars pages, to find a
// rule that sends a page to Indra alone (quick) or to the full pipeline.
// Output: bench/out/page-gate.json. (throwaway measurement script)
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { IndraOcrService } from "ppu-indra-ocr";
import { loadBench, pageImage } from "./load-cache.ts";

const session = { executionProviders: ["cpu"], intraOpNumThreads: 4, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" as const } } }, onSessionFallback: () => {} };
const indra = new IndraOcrService({ session });
await indra.initialize();
const { items } = await loadBench();
const out: Record<string, unknown> = {};
for (const it of items) {
  const img = await loadImage(pageImage(it.input.src));
  const c = createCanvas(img.width, img.height);
  c.getContext("2d").drawImage(img, 0, 0);
  const p = await indra.convert(c as never);
  const confs = p.lines.map((l) => l.conf);
  const labels: Record<string, number> = {};
  for (const b of p.blocks) labels[b.label] = (labels[b.label] ?? 0) + 1;
  out[it.id] = {
    lines: p.lines.length,
    lowShare: confs.filter((c) => c < 0.97).length / Math.max(1, confs.length),
    minConf: Math.min(...confs, 1),
    meanConf: confs.reduce((s, c) => s + c, 0) / Math.max(1, confs.length),
    mathLines: p.lines.filter((l) => /\$[^$]+\$/.test(l.text)).length,
    dollar: p.lines.filter((l) => l.text.includes("$")).length,
    htmlTable: (p.markdown ?? "").includes("<table"),
    labels, rotation: p.rotation, skew: p.skew, vertical: p.vertical,
  };
}
await Bun.write(path.join(import.meta.dir, "out/page-gate.json"), JSON.stringify(out));
await indra.destroy();
