// Reads a PDF page by page. A page whose text layer passes the engines'
// checks keeps that text; any other page is rendered and read like an image.
//
// Document mode goes through ppu-paddle-ocr's PDF reader, which calls back
// into `recognizeDocumentPage` for each rendered page. The callback returns
// Paddle's result (or an empty one) with snow-ocr's page attached as `snow`,
// which the reader passes through, typed, to the page it yields. It reads only
// the listed pages, so the pool can share one PDF between workers.
import type { IndraOcrService } from "ppu-indra-ocr";
import { loadPdfium, PdfiumDocument, convertPdf, type PdfPage } from "ppu-indra-ocr/pdf";
import type { DocumentPage, DocumentPageResult } from "ppu-paddle-ocr";
import { recognizePdfStream, type DocumentRecognizer } from "ppu-paddle-ocr/pdf";
import { paddleBlocks } from "../engines/paddle.ts";
import { indraBlocks, uprightTurn } from "../engines/indra.ts";
import { toMarkdown } from "../page/markdown.ts";
import type { Page } from "../page/types.ts";
import { canvasFromPixels, readPage, type Engines } from "./page-reader.ts";

/** Render resolution for OCR, the default of both PDF readers. */
const PDF_DPI = 200;

type WithFused = DocumentPageResult & { snow?: Page };

const NO_PADDLE_READING: DocumentPageResult = { markdown: "", text: "", blocks: [], rotation: 0, skew: 0, textSource: "ocr" };

async function* readPdfDocument(e: Extract<Engines, { mode: "document" }>, bytes: Uint8Array, pages: readonly number[] | undefined): AsyncGenerator<Page> {
  const recognizer: DocumentRecognizer<WithFused> = {
    recognizeDocumentPage: async (page: DocumentPage): Promise<WithFused> => {
      const canvas = canvasFromPixels(page.data, page.width, page.height);
      // A page without a text layer goes straight to snow-ocr's own reader,
      // so a scan gets the same page route, tilt correction and Indra-assisted
      // Paddle as an image. Paddle's result is then empty: the reader only
      // reads `textSource` and passes `snow` through.
      if (!page.knownText) return { ...NO_PADDLE_READING, snow: await readPage(e, canvas) };
      const paddle = await e.paddle.recognizeDocumentPage(page, { unwarp: false });
      if (paddle.textSource === "known") return paddle;
      return { ...paddle, snow: await readPage(e, canvas, paddle) };
    },
  };
  for await (const r of recognizePdfStream(recognizer, bytes, { dpi: PDF_DPI, pages })) {
    if (r.snow) {
      yield r.snow;
      continue;
    }
    if (r.source === "ocr") throw new Error(`PDF page ${r.pageNumber} was read by OCR but came back without the fused page`);
    const blocks = paddleBlocks(r, r.width, r.height);
    yield { blocks, markdown: toMarkdown(blocks), source: "text-layer", rotation: r.rotation, width: r.width, height: r.height, timings: {} };
  }
}

/**
 * The PDF's pages as Indra reads them, each with its size in pixels at
 * PDF_DPI, the frame of its boxes. Quick mode and the line reader read PDFs
 * through here.
 */
export async function* indraPdfPages(indra: IndraOcrService, bytes: Uint8Array, pages: readonly number[] | undefined): AsyncGenerator<{ page: PdfPage; width: number; height: number }> {
  const pdfium = await loadPdfium();
  const doc = new PdfiumDocument(pdfium, bytes);
  let sizes: (readonly [number, number])[];
  try {
    sizes = Array.from({ length: doc.pageCount }, (_, i) => {
      const p = doc.page(i);
      try {
        return p.size();
      } finally {
        p.close();
      }
    });
  } finally {
    doc.close();
  }
  for (const page of await convertPdf(indra, bytes, { pdfium, dpi: PDF_DPI, pages })) {
    if (page.source === "error") throw new Error(`PDF page ${page.pageNumber}: ${page.note}`);
    const [w, h] = sizes[page.pageNumber - 1]!;
    yield { page, width: Math.round((w * PDF_DPI) / 72), height: Math.round((h * PDF_DPI) / 72) };
  }
}

async function* readPdfQuick(e: Engines, bytes: Uint8Array, pages: readonly number[] | undefined): AsyncGenerator<Page> {
  for await (const { page: p, width, height } of indraPdfPages(e.indra, bytes, pages)) {
    yield { blocks: indraBlocks(p), markdown: p.markdown ?? p.text, source: p.source === "ocr" ? "indra" : "text-layer", rotation: uprightTurn(p.rotation), width, height, timings: p.timings };
  }
}

/** The PDF's pages in order, or only `pages` (numbers from 1), in that order. */
export function readPdf(e: Engines, bytes: Uint8Array, pages?: readonly number[]): AsyncGenerator<Page> {
  return e.mode === "document" ? readPdfDocument(e, bytes, pages) : readPdfQuick(e, bytes, pages);
}
