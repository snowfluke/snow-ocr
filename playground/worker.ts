// The playground's Web Worker: opens snow-ocr's engines on ONNX Runtime Web and
// reads one file at a time with snow-ocr's own page reader (src/read). The
// playground build maps the Node-only modules to playground/browser/.
import * as ort from "onnxruntime-web";
import { loadPdfium, PdfiumDocument } from "ppu-indra-ocr/pdf";
import { leftOutOfMarkdown } from "../src/page/markdown.ts";
import type { Block, Page } from "../src/page/types.ts";
import { closeEngines, openEngines, readPage, type Engines } from "../src/read/page-reader.ts";
import { readPdf } from "../src/read/pdf-reader.ts";
import { createCanvas } from "./browser/canvas.ts";
import { DownloadCancelled, installModelCache } from "./browser/model-cache.ts";
import type { BlockView, FromWorker, PageView, ReadMode, ToWorker } from "./messages.ts";

declare const MODEL_CACHE_NAME: string; // set by playground/build.ts

/** Reads the page dropped while they waited for their models. */
const dropped = new Set<number>();

/** The resolution snow-ocr renders PDF pages at (src/read/pdf-reader.ts), so boxes fit the shown page. */
const PDF_DPI = 200;

const post = (m: FromWorker, transfer: Transferable[] = []) => postMessage(m, { transfer });

// The ONNX Runtime files are served next to the page (playground/build.ts).
ort.env.wasm.wasmPaths = new URL("./ort/", self.location.href).href;
// Threads run only on a cross-origin isolated page (playground/_headers).
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;

/** The mode whose models are being opened, so each download is reported for it. */
let preparing: ReadMode = "quick";
const control = installModelCache(MODEL_CACHE_NAME, (p) => post({ type: "download", mode: preparing, ...p }));

const SESSION = { executionProviders: ["wasm"], intraOpNumThreads: 1, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" as const } } }, onSessionFallback: () => {} };

/**
 * Document mode's engines, once opened, also serve quick mode: they include
 * Indra, and keeping one set halves the memory. Opening them reads the
 * sample page once, so models that a page loads on first use download now.
 */
const opened: Partial<Record<ReadMode, Promise<Engines>>> = {};

async function openDocument(): Promise<Engines> {
  const engines = await openEngines("document", SESSION, null);
  const sample = await fetch(new URL("./sample-page.png", self.location.href));
  await readPage(engines, (await imageCanvas(await sample.arrayBuffer())) as never);
  return engines;
}

function prepare(mode: ReadMode): Promise<Engines> {
  const known = opened[mode];
  if (known) return known;
  preparing = mode;
  const engines = (async () => {
    await control;
    return mode === "quick" ? openEngines("quick", SESSION, null) : openDocument();
  })();
  opened[mode] = engines;
  engines.then(
    async (e) => {
      post({ type: "prepared", mode });
      if (mode !== "document") return;
      // Quick mode now reads with document mode's Indra.
      const quick = opened.quick;
      opened.quick = Promise.resolve({ mode: "quick", indra: e.indra, flattener: e.flattener });
      if (quick) await closeEngines(await quick).catch(() => {});
    },
    (error: unknown) => {
      // A failed or cancelled start must not be reused by the next read.
      if (opened[mode] === engines) delete opened[mode];
      post({ type: "prepare-failed", mode, cancelled: error instanceof DownloadCancelled, message: error instanceof Error ? error.message : String(error) });
    },
  );
  return engines;
}

/** An HTML tag, removed to get a table's text. */
const TAG = /<[^>]*>/g;

const lineText = (b: { lines: { segments: { text: string }[] }[] }) => b.lines.map((l) => l.segments.map((s) => s.text).join(" ")).join(" ");

function textOf(b: Block): string {
  switch (b.kind) {
    case "heading":
    case "text":
    case "figure":
      return lineText(b);
    case "table":
      return b.html.replace(TAG, " ");
    case "formula":
      return b.latex;
    case "code":
      return b.code;
  }
}

const isMath = (b: Block) => b.kind === "formula" || (b.kind === "text" && b.lines.length > 0 && b.lines.every((l) => l.segments.every((s) => s.kind === "math")));

function viewOf(page: Page, index: number, frame: { width: number; height: number }, image: ImageBitmap | null, seconds: number): PageView {
  const blocks: BlockView[] = page.blocks.map((b) => ({ kind: b.kind, box: b.box, text: textOf(b), leftOut: leftOutOfMarkdown(b), math: isMath(b) }));
  // Turned, straightened or flattened pages have boxes on the page as read, not on the original.
  // A PDF page's size is rounded on one side and not on the other, so it may differ by a pixel.
  const sameSize = Math.abs(page.width - frame.width) <= 2 && Math.abs(page.height - frame.height) <= 2;
  const boxesFitImage = page.rotation === 0 && page.timings.flatten === undefined && sameSize;
  return { index, page, markdown: page.markdown, blocks, width: page.width, height: page.height, boxesFitImage, image, seconds };
}

async function imageCanvas(bytes: ArrayBuffer) {
  const bitmap = await createImageBitmap(new Blob([bytes]));
  const canvas = createCanvas(bitmap.width, bitmap.height);
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

/** PDF page `index` (from 0) rendered as snow-ocr renders it for reading. */
function renderPdfPage(doc: PdfiumDocument, index: number): ImageBitmap {
  const page = doc.page(index);
  try {
    const gray = page.render(PDF_DPI / 72);
    const rgba = new Uint8ClampedArray(gray.width * gray.height * 4);
    for (let i = 0; i < gray.data.length; i++) rgba.set([gray.data[i]!, gray.data[i]!, gray.data[i]!, 255], i * 4);
    const canvas = new OffscreenCanvas(gray.width, gray.height);
    canvas.getContext("2d")!.putImageData(new ImageData(rgba, gray.width, gray.height), 0, 0);
    return canvas.transferToImageBitmap();
  } finally {
    page.close();
  }
}

async function readImage(m: Extract<ToWorker, { type: "read" }>, engines: Engines): Promise<void> {
  const start = performance.now();
  post({ type: "reading", id: m.id, page: 1, pages: 1 });
  const canvas = await imageCanvas(m.bytes);
  const page = await readPage(engines, canvas as never);
  post({ type: "page", id: m.id, ...viewOf(page, 0, canvas, null, (performance.now() - start) / 1000) });
}

async function readPdfFile(m: Extract<ToWorker, { type: "read" }>, engines: Engines): Promise<void> {
  const bytes = new Uint8Array(m.bytes);
  const doc = new PdfiumDocument(await loadPdfium(), bytes.slice());
  try {
    const pages = doc.pageCount;
    let index = 0;
    let start = performance.now();
    post({ type: "reading", id: m.id, page: 1, pages });
    for await (const page of readPdf(engines, bytes)) {
      const image = renderPdfPage(doc, index);
      post({ type: "page", id: m.id, ...viewOf(page, index, image, image, (performance.now() - start) / 1000) }, [image]);
      index++;
      start = performance.now();
      if (index < pages) post({ type: "reading", id: m.id, page: index + 1, pages });
    }
  } finally {
    doc.close();
  }
}

async function read(m: Extract<ToWorker, { type: "read" }>): Promise<void> {
  post({ type: "loading", id: m.id });
  const engines = await prepare(m.mode);
  if (dropped.delete(m.id)) return;
  // The read time leaves out model loading, so it is the time a page takes.
  const t0 = performance.now();
  await (m.kind === "pdf" ? readPdfFile(m, engines) : readImage(m, engines));
  post({ type: "done", id: m.id, seconds: (performance.now() - t0) / 1000 });
}

self.onmessage = (event: MessageEvent<ToWorker>) => {
  const m = event.data;
  if (m.type === "prepare") void prepare(m.mode).catch(() => {}); // reported as prepare-failed
  else if (m.type === "downloads") void control.then((c) => c[m.action]());
  else if (m.type === "cancel-read") dropped.add(m.id);
  // One read at a time: the page sends the next file after "done" or "failed".
  else read(m).catch((e: unknown) => post({ type: "failed", id: m.id, message: e instanceof Error ? e.message : String(e) }));
};
