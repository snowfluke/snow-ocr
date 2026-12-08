// src/engines/model-files.ts for the browser: the playground build maps that
// file here. Same contract: fetch the pinned URL once, check its SHA-256,
// fail loudly on a mismatch. The bytes are kept by the model cache
// (model-cache.ts), which serves every model fetch of the worker.

export type ModelFile = { url: string; sha256: string };

const hex = (buf: ArrayBuffer) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The bytes of `file`, checked against its SHA-256. */
export async function modelBytes(file: ModelFile): Promise<ArrayBuffer> {
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`snow-ocr: downloading ${file.url} failed: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  const got = hex(await crypto.subtle.digest("SHA-256", bytes));
  if (got !== file.sha256) throw new Error(`snow-ocr: ${file.url} has SHA-256 ${got}, expected ${file.sha256}`);
  return bytes;
}
