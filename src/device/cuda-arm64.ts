// `snow-ocr install-cuda`: gives onnxruntime-node a CUDA build on Linux ARM64
// for the NVIDIA GB10. onnxruntime-node's arm64 binding is
// compiled without CUDA, and ONNX Runtime publishes no Linux ARM64 CUDA build.
// This repository builds one (.github/workflows/onnxruntime-arm64-cuda.yml)
// and publishes the package's whole bin/napi-v6/linux/arm64 folder as a
// release asset. The command puts that folder in place of the installed one.
// After it, detectGpu (profile.ts) finds the cuda backend and the provider
// library, the same as on x64. The machine still needs the CUDA 13 runtime and
// cuDNN 9, and DGX OS does not install cuDNN, so the command ends with checks:
// the libraries the provider needs, the driver version, and one convolution
// on the GPU. Nobody ran this on a GB10 before 1.0.1 was released; the checks
// make the command say what is missing (bench/RESULTS.md, "GB10").
// The CUDA code is compiled for compute capability 12.1 only (the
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

/** The backend names the binding in `pkgDir` lists, read in a new process, because this process has the old binding loaded. */
function backendsOf(pkgDir: string): string[] {
  const script = `console.log(require(${JSON.stringify(pkgDir)}).listSupportedBackends().map((b) => b.name).join(","))`;
  return execFileSync(process.execPath, ["-e", script], { encoding: "utf8" }).trim().split(",");
}

const NOT_FOUND = /^\s*(\S+) => not found/gm;

/** The shared libraries `ldd` cannot find for the file, from its output. */
export function librariesNotFound(lddOutput: string): string[] {
  return [...new Set(Array.from(lddOutput.matchAll(NOT_FOUND), (m) => m[1]!))];
}

/**
 * Drivers below this one failed under load on the GB10 for an ONNX Runtime
 * user who read batches of pages with two worker processes: "CUDNN_FE failure
 * 11" in Conv and "CUBLAS_STATUS_INTERNAL_ERROR" in MatMul on 580.95.05 and
 * 580.126.09, none on 580.142 and 580.173.02 (DGX OS 7.5.0). One report, not
 * a statement by NVIDIA:
 * https://forums.developer.nvidia.com/t/gb10-dgx-spark-cudnn-fe-failure-11-and-cublas-status-internal-error-under-batch-load-fixed-by-driver-580-173/380948
 */
const FIRST_DRIVER_WITHOUT_REPORTED_FAILURES = "580.142";

/** True when driver version `a` is older than `b`, part by part ("580.95.05" is older than "580.142"). */
export function driverIsOlder(a: string, b: string): boolean {
  const x = a.split(".").map(Number), y = b.split(".").map(Number);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  }
  return false;
}

/**
 * A 145-byte ONNX model, y = Conv(x, w): x is 1 x 1 x 4 x 4 and w is a 3 x 3
 * kernel of ones, so each of the 4 outputs is the sum of a 3 x 3 window. A
 * convolution goes through cuDNN, the library a GB10 lacks until it is
 * installed. Checked on the CPU in cuda-arm64.test.ts.
 */
export const CONVOLUTION_MODEL =
  "CAg6hgEKDwoBeAoBdxIBeSIEQ29udhIEY29udiozCAEIAQgDCAMQAUIBd0okAACAPwAAgD8AAIA/AACAPwAAgD8AAIA/AACAPwAAgD8AAIA/WhsKAXgSFgoUCAESEAoCCAEKAggBCgIIBAoCCARiGwoBeRIWChQIARIQCgIIAQoCCAEKAggCCgIIAkIECgAQDQ==";
/** The model's output for the input 0, 1, ..., 15. */
export const CONVOLUTION_OUTPUT = [45, 54, 81, 90] as const;

/** Runs CONVOLUTION_MODEL with the given execution provider in a new process, which loads the binding now on disk. */
function convolutionOn(provider: "cuda", pkgDir: string): { ok: true } | { ok: false; error: string } {
  const script = `
    const ort = require(${JSON.stringify(pkgDir)});
    (async () => {
      const s = await ort.InferenceSession.create(Buffer.from(${JSON.stringify(CONVOLUTION_MODEL)}, "base64"), { executionProviders: [${JSON.stringify(provider)}] });
      const y = await s.run({ x: new ort.Tensor("float32", Float32Array.from({ length: 16 }, (_, i) => i), [1, 1, 4, 4]) });
      console.log(Array.from(y.y.data).join(","));
    })().catch((e) => { console.error(e && e.message ? e.message : String(e)); process.exit(1); });`;
  try {
    const out = execFileSync(process.execPath, ["-e", script], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 120_000 }).trim();
    return out === CONVOLUTION_OUTPUT.join(",") ? { ok: true } : { ok: false, error: `it returned ${out}, expected ${CONVOLUTION_OUTPUT.join(",")}` };
  } catch (e) {
    const stderr = (e as { stderr?: string }).stderr?.trim();
    return { ok: false, error: stderr || (e instanceof Error ? e.message : String(e)) };
  }
}

/** One field of `nvidia-smi --query-gpu` for the first GPU, or null when nvidia-smi finds none. */
function nvidiaSmi(field: string): string | null {
  try {
    const out = execFileSync("nvidia-smi", [`--query-gpu=${field}`, "--format=csv,noheader"], { encoding: "utf8", timeout: 5000 });
    return out.split("\n")[0]?.trim() || null;
  } catch {
    return null; // no driver or no GPU: the build still reads on the CPU
  }
}

/**
 * Says whether the machine can use the installed build: the libraries the
 * CUDA provider needs, the driver, and one convolution on the GPU. Throws
 * when the machine has an NVIDIA GPU that the build cannot use; without a GPU
 * (a CI runner) it only reports.
 */
function checkCudaRuntime(arm64Dir: string, pkgDir: string, hasGpu: boolean, log: (line: string) => void): void {
  let ldd: string;
  try {
    ldd = execFileSync("ldd", [path.join(arm64Dir, "libonnxruntime_providers_cuda.so")], { encoding: "utf8", timeout: 10_000 });
  } catch (e) {
    throw new Error(`ldd could not read the CUDA provider library: ${e instanceof Error ? e.message : String(e)}`);
  }
  const missing = librariesNotFound(ldd);
  if (missing.length) {
    const what = `the CUDA provider needs libraries that this machine does not have: ${missing.join(", ")}. Install the CUDA 13 runtime and cuDNN 9 (on DGX OS: sudo apt install cuda-libraries-13-0 libcudnn9-cuda-13), then run install-cuda again`;
    if (hasGpu) throw new Error(what);
    log(`${what}. No NVIDIA GPU was found here, so reads stay on the CPU`);
    return;
  }
  if (!hasGpu) {
    log("the CUDA libraries are present, and no NVIDIA GPU was found, so reads stay on the CPU");
    return;
  }
  const driver = nvidiaSmi("driver_version");
  if (driver && driverIsOlder(driver, FIRST_DRIVER_WITHOUT_REPORTED_FAILURES)) {
    log(`driver ${driver}: an ONNX Runtime user reports cuDNN and cuBLAS failures under load on the GB10 with drivers 580.95.05 and 580.126.09, and none with ${FIRST_DRIVER_WITHOUT_REPORTED_FAILURES} and later (DGX OS 7.5.0). If reads fail or fall back to the CPU, update DGX OS`);
  }
  const run = convolutionOn("cuda", pkgDir);
  if (!run.ok) throw new Error(`a test convolution did not run on the GPU: ${run.error}`);
  log(`a test convolution ran on the GPU (${nvidiaSmi("name") ?? "NVIDIA"}, driver ${driver ?? "unknown"}). The first line of a read names the GPU`);
}

/** Downloads the build, checks its hash, and puts its folder in place of onnxruntime-node's linux/arm64 folder. Then checks that the machine can use it. */
export async function installCudaArm64(log: (line: string) => void): Promise<void> {
  if (process.platform !== "linux" || process.arch !== "arm64") {
    throw new Error(`install-cuda is for Linux ARM64, and this is ${process.platform} ${process.arch}. On Linux x64, onnxruntime-node installs its CUDA provider itself`);
  }
  const cap = nvidiaSmi("compute_cap");
  if (cap !== null && cap !== BUILD.computeCapability) {
    throw new Error(`the CUDA build is compiled for the GB10 (compute capability ${BUILD.computeCapability}), and this GPU has ${cap}`);
  }
  const pkgDir = onnxRuntimeNodeDir();
  const version: string = JSON.parse(readFileSync(path.join(pkgDir, "package.json"), "utf8")).version;
  if (version !== BUILD.onnxRuntimeVersion) {
    throw new Error(`the CUDA build is for onnxruntime-node ${BUILD.onnxRuntimeVersion}, and ${pkgDir} has ${version}`);
  }
  const linuxDir = path.join(pkgDir, "bin", "napi-v6", "linux");
  const arm64Dir = path.join(linuxDir, "arm64");
  // A second run, after the CUDA libraries were installed, only repeats the checks.
  if (existsSync(path.join(arm64Dir, "libonnxruntime_providers_cuda.so")) && backendsOf(pkgDir).includes("cuda")) {
    log(`the CUDA build is already in ${arm64Dir}`);
    checkCudaRuntime(arm64Dir, pkgDir, cap !== null, log);
    return;
  }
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
    replaceEntries(extracted, arm64Dir);
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
  const backends = backendsOf(pkgDir);
  if (!backends.includes("cuda")) throw new Error(`after the install the binding lists ${backends.join(", ")}, without cuda`);
  log(`installed in ${arm64Dir}; the binding lists ${backends.join(", ")}. Reinstall onnxruntime-node to go back to its CPU build`);
  checkCudaRuntime(arm64Dir, pkgDir, cap !== null, log);
}
