// `snow-ocr install-cuda`: gives onnxruntime-node a CUDA build on Linux ARM64
// for the NVIDIA GB10. onnxruntime-node's arm64 binding is
// compiled without CUDA, and ONNX Runtime publishes no Linux ARM64 CUDA build.
// This repository builds one (.github/workflows/onnxruntime-arm64-cuda.yml)
// and publishes the package's whole bin/napi-v6/linux/arm64 folder as a
// release asset. The command puts that folder in place of the installed one.
// After it, detectGpu (profile.ts) finds the cuda backend and the provider
// library, the same as on x64. The machine still needs the CUDA 13 runtime and
// cuDNN 9. The CUDA code is compiled for compute capability 12.1 only (the
// GB10), because each added GPU architecture adds build hours on the 4-core
// runner; another GPU would fail when a session starts, so the command refuses it.
// ponytail: npm package only. The linux-arm64 release binary and the ARM64
// Docker image stay on the CPU; embedding this binding in the binary build
// and fetching the provider on the first run, as scripts/binary/cuda-provider.ts
// does on x64, would clear it.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

/** The build for onnxruntime-node 1.31.1, pinned by its SHA-256. */
const BUILD = {
  /** The compute capability its CUDA code is compiled for (CMAKE_CUDA_ARCHITECTURES=121). */
  computeCapability: "12.1",
  onnxRuntimeVersion: "1.31.1",
  url: "https://github.com/snowfluke/snow-ocr/releases/download/ort-1.31.1-linux-arm64-cuda13/onnxruntime-node-1.31.1-linux-arm64-cuda13.tar.gz",
  sha256: "eb7f04bd3773c8216eeac78d26bb9eed05147726137e6067484d2ad8bacf6949",
  /** The folder at the top of the tarball. */
  folder: "linux-arm64",
};

/**
 * Moves every entry of `staged` into `dest`, replacing the entry of the same
 * name. A rename replaces the name, not the file, so a file that Bun's install
 * hard-linked from its global cache keeps its old contents there, and other
 * projects that use the cache keep the CPU build.
 */
export function replaceEntries(staged: string, dest: string): void {
  for (const name of readdirSync(staged)) renameSync(path.join(staged, name), path.join(dest, name));
}

/** The installed onnxruntime-node folder, as this module resolves it. */
function onnxRuntimeNodeDir(): string {
  return path.join(path.dirname(createRequire(import.meta.url).resolve("onnxruntime-node")), "..");
}

/** The compute capability of the first NVIDIA GPU, or null when nvidia-smi finds none. */
function computeCapability(): string | null {
  try {
    const out = execFileSync("nvidia-smi", ["--query-gpu=compute_cap", "--format=csv,noheader"], { encoding: "utf8", timeout: 5000 });
    return out.split("\n")[0]?.trim() || null;
  } catch {
    return null; // no driver or no GPU: the build still reads on the CPU
  }
}

/** The backend names the binding in `pkgDir` lists, read in a new process, because this process has the old binding loaded. */
function backendsOf(pkgDir: string): string[] {
  const script = `console.log(require(${JSON.stringify(pkgDir)}).listSupportedBackends().map((b) => b.name).join(","))`;
  return execFileSync(process.execPath, ["-e", script], { encoding: "utf8" }).trim().split(",");
}

/** Downloads the build, checks its hash, and puts its folder in place of onnxruntime-node's linux/arm64 folder. */
export async function installCudaArm64(log: (line: string) => void): Promise<void> {
  if (process.platform !== "linux" || process.arch !== "arm64") {
    throw new Error(`install-cuda is for Linux ARM64, and this is ${process.platform} ${process.arch}. On Linux x64, onnxruntime-node installs its CUDA provider itself`);
  }
  const cap = computeCapability();
  if (cap !== null && cap !== BUILD.computeCapability) {
    throw new Error(`the CUDA build is compiled for the GB10 (compute capability ${BUILD.computeCapability}), and this GPU has ${cap}`);
  }
  const pkgDir = onnxRuntimeNodeDir();
  const version: string = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8")).version;
  if (version !== BUILD.onnxRuntimeVersion) {
    throw new Error(`the CUDA build is for onnxruntime-node ${BUILD.onnxRuntimeVersion}, and ${pkgDir} has ${version}`);
  }
  const linuxDir = path.join(pkgDir, "bin", "napi-v6", "linux");
  // In the same folder as the destination, so that the renames stay on one file system.
  const staging = path.join(linuxDir, `.arm64-cuda.${process.pid}`);
  mkdirSync(staging);
  try {
    log(`downloading ONNX Runtime ${BUILD.onnxRuntimeVersion} with CUDA for ARM64 (87 MB) from ${BUILD.url}`);
    const res = await fetch(BUILD.url);
    if (!res.ok) throw new Error(`GET ${BUILD.url}: ${res.status}`);
    const bytes = new Uint8Array(await res.arrayBuffer());
    const hash = createHash("sha256").update(bytes).digest("hex");
    if (hash !== BUILD.sha256) throw new Error(`the download has SHA-256 ${hash}, expected ${BUILD.sha256}`);
    const tarball = path.join(staging, "build.tar.gz");
    writeFileSync(tarball, bytes);
    execFileSync("tar", ["-xzf", tarball, "-C", staging]);
    const extracted = path.join(staging, BUILD.folder);
    if (!existsSync(path.join(extracted, "libonnxruntime_providers_cuda.so"))) throw new Error(`the tarball has no ${BUILD.folder}/libonnxruntime_providers_cuda.so`);
    replaceEntries(extracted, path.join(linuxDir, "arm64"));
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  const backends = backendsOf(pkgDir);
  if (!backends.includes("cuda")) throw new Error(`after the install the binding lists ${backends.join(", ")}, without cuda`);
  log(`installed in ${path.join(linuxDir, "arm64")}; the binding lists ${backends.join(", ")}. Reinstall onnxruntime-node to go back to its CPU build`);
}
