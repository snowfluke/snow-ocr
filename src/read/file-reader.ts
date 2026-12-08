// Reads one file, an image or a PDF, with engines that are already open. The
// pool's worker processes and the in-process service both read through here.
import { createCanvas, loadImage } from "@napi-rs/canvas";
import type { Page } from "../page/types.ts";
import type { FileKind } from "../pool/messages.ts";
import { readPage, type Engines } from "./page-reader.ts";
import { readPdf } from "./pdf-reader.ts";

/** An image file's bytes drawn on a canvas the engines accept. */
export async function decodeImage(bytes: Uint8Array) {
  const img = await loadImage(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
  const canvas = createCanvas(img.width, img.height);
  canvas.getContext("2d").drawImage(img, 0, 0);
  return canvas;
}

/** The file's pages in order: one for an image, one per PDF page (or per page of `pdfPages`, numbers from 1). */
export async function* readFile(engines: Engines, kind: FileKind, bytes: Uint8Array, pdfPages?: readonly number[]): AsyncGenerator<Page> {
  if (kind === "pdf") yield* readPdf(engines, bytes, pdfPages);
  else yield await readPage(engines, await decodeImage(bytes));
}
