// Reads a PDF page by page. A page whose text layer passes the engines'
// checks keeps that text; any other page is rendered and read like an image.
//
// Document mode goes through ppu-paddle-ocr's PDF reader, which calls back
// into `recognizeDocumentPage` for each rendered page. The callback returns
// Paddle's result (or an empty one) with snow-ocr's page attached as `snow`, and the reader
// passes extra fields through to the page it yields. (debt: that pass-through
// is ppu-paddle-ocr 6.9.0 behaviour, not a documented contract; the PDF test
// fails if it stops. A page-range option in the reader would remove it.)
import { loadPdfium, PdfiumDocument, convertPdf } from "ppu-indra-ocr/pdf";
import type { DocumentPage, DocumentPageResult } from "ppu-paddle-ocr";
import { recognizePdfStream, type PdfPageResult } from "ppu-paddle-ocr/pdf";
import { paddleBlocks } from "../engines/paddle.ts";
import { indraBlocks } from "../engines/indra.ts";
import { toMarkdown } from "../page/markdown.ts";
import type { Page } from "../page/types.ts";
import { canvasFromPixels, readPage, type Engines } from "./page-reader.ts";

/** Render resolution for OCR, the default of both PDF readers. */
const PDF_DPI = 200;

type WithFused = DocumentPageResult & { snow?: Page };

const NO_PADDLE_READING: DocumentPageResult = { markdown: "", text: "", blocks: [], rotation: 0, skew: 0, textSource: "ocr" };

function fusedOf(r: PdfPageResult): Page | undefined {
  return "snow" in r ? (r as PdfPageResult & { snow?: Page }).snow : undefined;
}

async function* readPdfDocument(e: Extract<Engines, { mode: "document" }>, bytes: Uint8Array): AsyncGenerator<Page> {
  const recognizer = {
    recognizeDocumentPage: async (page: DocumentPage): Promise<WithFused> => {
      const canvas = canvasFromPixels(page.data, page.width, page.height);
      // A page without a text layer goes straight to snow-ocr's own reader,
      // so a scan gets the same page route, tilt correction and Indra-assisted
      // Paddle as an image. Paddle's result is then empty: the reader only
      // reads `textSource` and passes `snow` through.
      if (!page.knownText) return { ...NO_PADDLE_READING, snow: await readPage(e, canvas) };
      const paddle = await e.paddle.recognizeDocumentPage(page);
      if (paddle.textSource === "known") return paddle;
      return { ...paddle, snow: await readPage(e, canvas, paddle) };
    },
  };
  for await (const r of recognizePdfStream(recognizer, bytes, { dpi: PDF_DPI })) {
    const fused = fusedOf(r);
    if (fused) {
      yield fused;
      continue;
    }
    if (r.source === "ocr") throw new Error(`PDF page ${r.pageNumber} was read by OCR but came back without the fused page`);
    const blocks = paddleBlocks(r, r.width, r.height);
    yield { blocks, markdown: toMarkdown(blocks), source: "text-layer", rotation: r.rotation, width: r.width, height: r.height, timings: {} };
  }
}

async function* readPdfQuick(e: Engines, bytes: Uint8Array): AsyncGenerator<Page> {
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
  const pages = await convertPdf(e.indra, bytes, { pdfium, dpi: PDF_DPI });
  for (const [i, p] of pages.entries()) {
    if (p.source === "error") throw new Error(`PDF page ${i + 1}: ${p.note}`);
    const [w, h] = sizes[i];
    const width = Math.round((w * PDF_DPI) / 72), height = Math.round((h * PDF_DPI) / 72);
    yield { blocks: indraBlocks(p), markdown: p.markdown ?? p.text, source: p.source === "ocr" ? "indra" : "text-layer", rotation: p.rotation, width, height, timings: p.timings };
  }
}

export function readPdf(e: Engines, bytes: Uint8Array): AsyncGenerator<Page> {
  return e.mode === "document" ? readPdfDocument(e, bytes) : readPdfQuick(e, bytes);
}
