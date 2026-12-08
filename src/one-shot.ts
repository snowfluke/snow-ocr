// One call per file, with no object to create or close: the engines load in
// this process, read the file and are released. Each call loads the models
// again (seconds), so a caller with many files uses SnowOcr or
// SnowOcrService instead. Named as ppu-paddle-ocr's one-call functions are.
import type { FileInput } from "./file-input.ts";
import type { Page, TextPage } from "./page/types.ts";
import { SnowOcrService, type SnowOcrServiceOptions } from "./snow-ocr-service.ts";

async function once<T>(service: SnowOcrService, read: (s: SnowOcrService) => Promise<T>): Promise<T> {
  await service.initialize();
  try {
    return await read(service);
  } finally {
    await service.destroy();
  }
}

/** Options of `ocr()`: it always reads with Indra alone, so it has no mode. */
export type OcrOptions = Omit<SnowOcrServiceOptions, "mode">;

/** Reads an image (one page) or a PDF (every page) as text lines, each with its box and confidence. */
export function ocr(input: FileInput, options: OcrOptions = {}): Promise<TextPage[]> {
  return once(new SnowOcrService({ ...options, mode: "quick" }), (s) => s.recognize(input));
}

/** Reads an image (one page) or a PDF (every page) as document pages: blocks in reading order and Markdown. */
export function ocrDocument(input: FileInput, options: SnowOcrServiceOptions = {}): Promise<Page[]> {
  return once(new SnowOcrService(options), (s) => s.recognizeDocument(input));
}
