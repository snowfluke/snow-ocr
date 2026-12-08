// Gives the Linux x64 binary ONNX Runtime's CUDA provider when the machine
// has an NVIDIA GPU. The provider is about 245 MB (NuGet package
// Microsoft.ML.OnnxRuntime.Gpu.Linux), too large to embed, so the binary
// fetches it once, the same package onnxruntime-node's install script uses,
// keeps the two files it needs in ~/.cache/snow-ocr, and copies them next to
// the extracted ONNX Runtime library, where ONNX Runtime looks for providers.
// The machine still needs the CUDA 13 runtime and cuDNN 9.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, renameSync, rmSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { inflateRawSync } from "node:zlib";

/** The package for onnxruntime-node 1.31.1, pinned by its SHA-256. */
const PACKAGE = {
  version: "1.31.1",
  url: "https://api.nuget.org/v3-flatcontainer/microsoft.ml.onnxruntime.gpu.linux/1.31.1/microsoft.ml.onnxruntime.gpu.linux.1.31.1.nupkg",
  sha256: "cfb5315b87f812d8d91194075eb4aab3cbfd97a932f2b56c9bfa41e36087c4a2",
};
const FILES = ["libonnxruntime_providers_cuda.so", "libonnxruntime_providers_shared.so"] as const;
const IN_PACKAGE = "runtimes/linux-x64/native/";

const hasNvidiaGpu = (): boolean => {
  try {
    execFileSync("nvidia-smi", ["-L"], { stdio: "ignore", timeout: 5000 });
    return true;
  } catch {
    return false; // no driver or no GPU
  }
};

type ZipEntry = { method: number; compressedSize: number; localHeader: number };

/** The entries of a zip file (a .nupkg is one), by name, from its central directory. */
async function zipEntries(file: string): Promise<Map<string, ZipEntry>> {
  const size = statSync(file).size;
  const tailStart = Math.max(0, size - 65_557);
  const tail = new DataView(await Bun.file(file).slice(tailStart, size).arrayBuffer());
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) if (tail.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error("not a zip file: no end of central directory");
  const count = tail.getUint16(eocd + 10, true);
  const dirSize = tail.getUint32(eocd + 12, true);
  const dirOffset = tail.getUint32(eocd + 16, true);
  const dir = new DataView(await Bun.file(file).slice(dirOffset, dirOffset + dirSize).arrayBuffer());
  const entries = new Map<string, ZipEntry>();
  for (let at = 0, i = 0; i < count; i++) {
    if (dir.getUint32(at, true) !== 0x02014b50) throw new Error("bad zip central directory");
    const nameLength = dir.getUint16(at + 28, true);
    const name = new TextDecoder().decode(new Uint8Array(dir.buffer, at + 46, nameLength));
    entries.set(name, { method: dir.getUint16(at + 10, true), compressedSize: dir.getUint32(at + 20, true), localHeader: dir.getUint32(at + 42, true) });
    at += 46 + nameLength + dir.getUint16(at + 30, true) + dir.getUint16(at + 32, true);
  }
  return entries;
}

async function unzipEntry(file: string, entry: ZipEntry): Promise<Uint8Array> {
  const header = new DataView(await Bun.file(file).slice(entry.localHeader, entry.localHeader + 30).arrayBuffer());
  const start = entry.localHeader + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const data = new Uint8Array(await Bun.file(file).slice(start, start + entry.compressedSize).arrayBuffer());
  if (entry.method === 0) return data;
  if (entry.method === 8) return inflateRawSync(data);
  throw new Error(`zip compression method ${entry.method} is not supported`);
}

/** Downloads the package, checks its hash, and writes the provider files into `cacheDir`. */
async function fetchProvider(cacheDir: string, log: (line: string) => void): Promise<void> {
  mkdirSync(cacheDir, { recursive: true });
  const nupkg = join(cacheDir, `package.${process.pid}.nupkg`);
  log(`downloading ONNX Runtime's CUDA provider (245 MB, once) from ${PACKAGE.url}`);
  try {
    const res = await fetch(PACKAGE.url);
    if (!res.ok) throw new Error(`GET ${PACKAGE.url}: ${res.status}`);
    await Bun.write(nupkg, res);
    const hash = createHash("sha256").update(new Uint8Array(await Bun.file(nupkg).arrayBuffer())).digest("hex");
    if (hash !== PACKAGE.sha256) throw new Error(`the CUDA provider package has SHA-256 ${hash}, expected ${PACKAGE.sha256}`);
    const entries = await zipEntries(nupkg);
    for (const name of FILES) {
      const entry = entries.get(IN_PACKAGE + name);
      if (!entry) throw new Error(`${IN_PACKAGE + name} is not in the package`);
      const tmp = join(cacheDir, `${name}.${process.pid}.tmp`);
      await Bun.write(tmp, await unzipEntry(nupkg, entry));
      renameSync(tmp, join(cacheDir, name));
    }
  } finally {
    rmSync(nupkg, { force: true });
  }
}

/**
 * Puts the CUDA provider next to the ONNX Runtime library in `nativeDir` when
 * this is Linux x64 with an NVIDIA GPU, fetching it first if the cache does
 * not have it. Returns true when the provider is in place. A failed download
 * is reported through `log` and leaves the binary on the CPU.
 */
export async function ensureCudaProvider(nativeDir: string, log: (line: string) => void): Promise<boolean> {
  if (process.platform !== "linux" || process.arch !== "x64" || !hasNvidiaGpu()) return false;
  const cacheDir = join(homedir(), ".cache", "snow-ocr", `onnxruntime-cuda-${PACKAGE.version}`);
  if (!FILES.every((f) => existsSync(join(cacheDir, f)))) {
    try {
      await fetchProvider(cacheDir, log);
    } catch (e) {
      log(`the CUDA provider is not available, so snow-ocr uses the CPU: ${e instanceof Error ? e.message : String(e)}`);
      return false;
    }
  }
  for (const f of FILES) {
    const dest = join(nativeDir, f);
    if (!existsSync(dest) || statSync(dest).size !== statSync(join(cacheDir, f)).size) copyFileSync(join(cacheDir, f), dest);
  }
  return true;
}
