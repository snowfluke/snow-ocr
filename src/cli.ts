#!/usr/bin/env node
// Command line: read images and PDFs, print Markdown, text lines or JSON.
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { SnowOcr } from "./snow-ocr.ts";

const USAGE = `Usage: snow-ocr <file>... [options]
       snow-ocr install-cuda

Reads images and PDFs and prints each page as Markdown.

On Linux ARM64, install-cuda puts an ONNX Runtime build with CUDA in place of
onnxruntime-node's CPU build, so that snow-ocr can use an NVIDIA GPU such as
the GB10.

Options:
  --lines          Print the text lines only, with no layout (with --json:
                   each line's box and confidence)
  --quick          Indra only: faster, without layout fusion
  --workers <n>    Worker processes (default: from CPU cores and memory)
  --no-gpu         Do not use a detected GPU
  --json           Print the pages as JSON
  --out <dir>      Write one file per input instead of printing
  --version        Show the version
  --help           Show this text`;

if (process.argv[2] === "install-cuda") {
  const { installCudaArm64 } = await import("./device/cuda-arm64.ts");
  try {
    await installCudaArm64((line) => console.error(`snow-ocr: ${line}`));
    process.exit(0);
  } catch (e) {
    console.error(`snow-ocr: install-cuda: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    lines: { type: "boolean" },
    quick: { type: "boolean" },
    workers: { type: "string" },
    "no-gpu": { type: "boolean" },
    json: { type: "boolean" },
    out: { type: "string" },
    help: { type: "boolean" },
    version: { type: "boolean" },
  },
});

if (values.version) {
  // A standalone binary has the version compiled in; from source or the package, package.json is one folder up.
  const version = process.env.SNOW_OCR_VERSION ?? JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")).version;
  console.log(version);
  process.exit(0);
}

if (values.help || positionals.length === 0) {
  console.log(USAGE);
  process.exit(values.help ? 0 : 2);
}

const workers = values.workers === undefined ? undefined : Number(values.workers);
const ocr = SnowOcr.create({
  // Text lines are read by Indra in either mode, so --lines needs only quick mode's models.
  mode: values.quick || values.lines ? "quick" : "document",
  workers,
  gpu: !values["no-gpu"],
  onNotice: (n) => console.error(`snow-ocr: ${n.kind}: ${n.message}`),
});
const d = ocr.device;
console.error(`snow-ocr: ${ocr.mode} mode, ${d.maxWorkers} worker(s) x ${d.threadsPerWorker} thread(s), ${d.gpu ? `GPU ${d.gpu.name} (${d.gpu.provider})` : "CPU"}`);

/** The file's output: JSON of the pages, or their text lines or Markdown. */
async function outputOf(file: string): Promise<string> {
  const pages = values.lines ? await ocr.recognize(file) : await ocr.recognizeDocument(file);
  if (values.json) return JSON.stringify(pages, null, 2);
  return pages.map((p) => ("markdown" in p ? p.markdown : p.text)).join("\n\n---\n\n");
}

if (values.out) await mkdir(values.out, { recursive: true });
// One output file per input: "report.md", or "report.pdf.md" when another input has the same name without its extension.
const stems = positionals.map((f) => path.parse(f).name);
const outName = (file: string) => {
  const { name, base } = path.parse(file);
  return `${stems.filter((s) => s === name).length > 1 ? base : name}.${values.json ? "json" : values.lines ? "txt" : "md"}`;
};
let failed = 0;
await Promise.all(
  positionals.map(async (file) => {
    try {
      const text = await outputOf(file);
      if (values.out) await writeFile(path.join(values.out, outName(file)), text);
      else console.log(positionals.length > 1 ? `<!-- ${file} -->\n${text}` : text);
    } catch (e) {
      failed++;
      console.error(`snow-ocr: ${file}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }),
);
await ocr.close();
process.exit(failed ? 1 : 0);
