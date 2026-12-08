// The file a caller hands to snow-ocr, as bytes, with its kind. Both entry
// points (the pool and the in-process service) take files through here.
import { readFile } from "node:fs/promises";
import { isPdf } from "ppu-indra-ocr";
import type { FileKind } from "./pool/messages.ts";

/** A file to read: its bytes, or a path on disk. */
export type FileInput = Uint8Array | ArrayBuffer | string;

export async function fileOf(input: FileInput): Promise<{ kind: FileKind; bytes: Uint8Array }> {
  const bytes = typeof input === "string" ? new Uint8Array(await readFile(input)) : input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.byteLength === 0) throw new TypeError("the file is empty");
  return { kind: isPdf(bytes) ? "pdf" : "image", bytes };
}
