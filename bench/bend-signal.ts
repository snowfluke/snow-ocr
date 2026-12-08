// ArbDR's bend per image (the measure of src/read/page-curl.ts), for choosing
// and checking the flatten threshold on flat and photographed page sets.
// Appends "set<TAB>file<TAB>degrees<TAB>width<TAB>height" to bench/out/bend-signal.tsv.
// Usage: bun bench/bend-signal.ts <set name> <image folder>
import { appendFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";
import { bendOf, closeArbdr, openArbdr } from "../src/engines/arbdr.ts";

const [set, dir] = process.argv.slice(2);
if (!set || !dir) throw new Error("usage: bun bench/bend-signal.ts <set name> <image folder>");
const arbdr = await openArbdr({ executionProviders: ["cpu"], intraOpNumThreads: 4, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" } } }, onSessionFallback: () => {} }, null);
const out = path.join(import.meta.dir, "out", "bend-signal.tsv");
const files = readdirSync(dir).filter((f) => /\.(png|jpe?g)$/i.test(f)).sort();
const t0 = performance.now();
for (const f of files) {
  const img = await loadImage(path.join(dir, f));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  appendFileSync(out, `${set}\t${f}\t${(await bendOf(canvas, arbdr)).degrees.toFixed(3)}\t${img.width}\t${img.height}\n`);
}
await closeArbdr(arbdr);
console.log(`${set}: ${files.length} images, ${((performance.now() - t0) / files.length).toFixed(0)} ms each`);
