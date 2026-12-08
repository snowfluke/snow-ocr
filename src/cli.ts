#!/usr/bin/env node
// Command line: read images and PDFs, print Markdown or JSON.
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { SnowOcr } from "./snow-ocr.ts";
import type { Page } from "./page/types.ts";

const USAGE = `Usage: snow-ocr <file>... [options]

Reads images and PDFs and prints each page as Markdown.

Options:
  --quick          Indra only: faster, without layout fusion
  --workers <n>    Worker processes (default: from CPU cores and memory)
  --no-gpu         Do not use a detected GPU
  --json           Print the pages as JSON
  --out <dir>      Write one file per input instead of printing
  --version        Show the version
  --help           Show this text`;

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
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
  mode: values.quick ? "quick" : "document",
  workers,
  gpu: !values["no-gpu"],
  onNotice: (n) => console.error(`snow-ocr: ${n.kind}: ${n.message}`),
});
const d = ocr.device;
console.error(`snow-ocr: ${ocr.mode} mode, ${d.maxWorkers} worker(s) x ${d.threadsPerWorker} thread(s), ${d.gpu ? `GPU ${d.gpu.name} (${d.gpu.provider})` : "CPU"}`);

const render = (pages: Page[]) =>
  values.json ? JSON.stringify(pages, null, 2) : pages.map((p) => p.markdown).join("\n\n---\n\n");

if (values.out) await mkdir(values.out, { recursive: true });
// One output file per input: "report.md", or "report.pdf.md" when another input has the same name without its extension.
const stems = positionals.map((f) => path.parse(f).name);
const outName = (file: string) => {
  const { name, base } = path.parse(file);
  return `${stems.filter((s) => s === name).length > 1 ? base : name}.${values.json ? "json" : "md"}`;
};
let failed = 0;
await Promise.all(
  positionals.map(async (file) => {
    try {
      const text = render(await ocr.read(file));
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
