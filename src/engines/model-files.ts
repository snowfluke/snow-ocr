// Model files snow-ocr adds to the ones the engine packages fetch themselves.
// Each is fetched once from a pinned URL into ~/.cache/snow-ocr and checked
// against its SHA-256 before use, so a changed or broken download fails
// loudly instead of loading another model.
import { createHash } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export type ModelFile = { url: string; sha256: string };

const CACHE_DIR = path.join(os.homedir(), ".cache", "snow-ocr");
/** Hugging Face resets connections now and then; a first run should not fail on one. */
const DOWNLOAD_ATTEMPTS = 3;
const RETRY_DELAY_MS = 2000;

async function download(url: string): Promise<Uint8Array> {
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return new Uint8Array(await response.arrayBuffer());
    } catch (error) {
      if (attempt >= DOWNLOAD_ATTEMPTS) throw new Error(`snow-ocr: downloading ${url} failed ${attempt} times: ${String(error)}`);
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS * attempt));
    }
  }
}

async function sha256Of(file: string): Promise<string | null> {
  try {
    const hash = createHash("sha256");
    for await (const chunk of createReadStream(file)) hash.update(chunk as Buffer);
    return hash.digest("hex");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

/** The local path of `file`, downloaded and verified on first use. */
export async function modelPath(file: ModelFile): Promise<string> {
  const target = path.join(CACHE_DIR, file.sha256.slice(0, 16), path.basename(new URL(file.url).pathname));
  if ((await sha256Of(target)) === file.sha256) return target;
  await mkdir(path.dirname(target), { recursive: true });
  const bytes = await download(file.url);
  const got = createHash("sha256").update(bytes).digest("hex");
  if (got !== file.sha256) throw new Error(`snow-ocr: ${file.url} has SHA-256 ${got}, expected ${file.sha256}`);
  // Workers may download at the same time; each writes its own file and the rename is atomic.
  const partial = `${target}.${process.pid}.part`;
  try {
    await writeFile(partial, bytes);
    await rename(partial, target);
  } finally {
    await rm(partial, { force: true });
  }
  return target;
}

/** The bytes of `file`, for an engine that takes a model as an ArrayBuffer. */
export async function modelBytes(file: ModelFile): Promise<ArrayBuffer> {
  const bytes = await readFile(await modelPath(file));
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}
