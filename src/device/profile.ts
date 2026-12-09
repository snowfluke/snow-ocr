// Reads the machine once and decides how to run on it: which GPU provider,
// how many worker processes, and how many ONNX threads each one gets.
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { listSupportedBackends } from "onnxruntime-node";

export type ReadMode = "document" | "quick";

/** Checks a caller's mode option; both entry points take it. */
export function readModeOf(value: unknown): ReadMode {
  if (value === undefined) return "document";
  if (value === "document" || value === "quick") return value;
  throw new TypeError(`mode must be "document" or "quick", got ${String(value)}`);
}

/** A GPU that runs the fixed-shape models (Paddle's layout, ArbDR); the rest stays on the CPU. */
export type GpuInfo = { provider: "cuda"; name: string; memoryMiB: number };

export type DeviceProfile = {
  cpuCount: number;
  totalMemoryMiB: number;
  gpu: GpuInfo | null;
  /** Most worker processes the pool may run at once. */
  maxWorkers: number;
  /** How many of those workers put their fixed-shape models on the GPU; the others run on the CPU alone. */
  gpuWorkers: number;
  threadsPerWorker: number;
};

/**
 * Memory budget of one worker. Measured on an Apple M1: a document worker
 * (Paddle and Indra) peaked at 1879 to 2440 MiB over six runs of
 * bench/profile-document.ts (RSS sampled every 0.1 s); Indra alone peaked at
 * 1767 MiB in its own process. The budget adds room above the highest peak.
 * (ponytail: fixed estimates; measuring the first worker's RSS and resizing
 * the pool would follow the real machine.)
 */
export const WORKER_MEMORY_MIB: Record<ReadMode, number> = { document: 2700, quick: 2000 };

/** Memory left to the operating system and other programs. */
const RESERVED_MEMORY_MIB = 2048;

/** ONNX threads per worker that gave the best throughput on the benchmark machine (pool 10 x 2 on 20 cores). */
const THREADS_PER_WORKER = 2;

/**
 * Most ONNX threads one worker gets. On an Apple M1 (4 performance and 4
 * efficiency cores), one document worker with 8 threads used 66.3 CPU s and
 * 9.0 s a page; with 4 threads, 29.9 CPU s and 7.4 s (bench/RESULTS.md, 12
 * pages). Without this cap a single worker (`workers: 1`, or memory for only
 * one) took every core. (ponytail: measured on one machine; a per-machine
 * value from the performance-core count would follow other CPUs.)
 */
const MAX_THREADS_PER_WORKER = 4;

/**
 * GPU memory one worker holds with Paddle's layout model and ArbDR on CUDA.
 * Measured in WSL on an RTX 3050 (4 GB): two workers held at most 3,110 MiB
 * together on the 130 DocUNet photos and 2,894 MiB on the 86 Benchmars pages
 * (2026-12-08), about 1,555 MiB each, close to this budget. (ponytail: one
 * card; reading each worker's real use from nvidia-smi would follow other GPUs.)
 */
export const GPU_WORKER_MIB = 1600;
/** GPU memory left to the display and other programs. */
const RESERVED_GPU_MIB = 512;

/**
 * True when onnxruntime-node's CUDA provider library is installed. The
 * binding lists "cuda" even without it: an install that skipped the CUDA
 * download (Bun without `bun pm trust`), and the standalone binaries, which
 * embed only the CPU library. Without the file every GPU session would fail
 * and fall back.
 */
function hasCudaProviderLibrary(): boolean {
  if (onnxRuntimeLibraryDir) return existsSync(path.join(onnxRuntimeLibraryDir, CUDA_PROVIDER));
  let entry: string;
  try {
    entry = createRequire(import.meta.url).resolve("onnxruntime-node");
  } catch {
    return false; // no node_modules to resolve from, and no folder set with useOnnxRuntimeLibraryDir
  }
  return existsSync(path.join(path.dirname(entry), "..", "bin", "napi-v6", "linux", process.arch, CUDA_PROVIDER));
}

const CUDA_PROVIDER = "libonnxruntime_providers_cuda.so";
let onnxRuntimeLibraryDir: string | null = null;

/**
 * Tells GPU detection where ONNX Runtime's library and providers are, for a
 * standalone binary that extracts them outside node_modules
 * (scripts/binary/cuda-provider.ts). Not exported from the package index.
 */
export function useOnnxRuntimeLibraryDir(dir: string): void {
  onnxRuntimeLibraryDir = dir;
}

/** nvidia-smi's answer for a GPU without memory of its own, such as the GB10, which shares the system memory. */
const SHARED_MEMORY = /^\[N\/A\]$|^Not Supported$/;

/**
 * The first GPU in the output of `nvidia-smi --query-gpu=name,memory.total
 * --format=csv,noheader,nounits`, or null when there is none. A GPU that
 * shares the system memory gets `systemMemoryMiB`. (ponytail: the workers'
 * own memory budget (WORKER_MEMORY_MIB) comes from the same memory there, and
 * deviceProfile does not subtract it; the GB10 has 128 GB, so this has room.)
 */
export function gpuOfNvidiaSmi(out: string, systemMemoryMiB: number): { name: string; memoryMiB: number } | null {
  const [name, memory = ""] = (out.split("\n")[0] ?? "").split(",").map((f) => f.trim());
  if (!name) return null;
  if (SHARED_MEMORY.test(memory)) return { name, memoryMiB: systemMemoryMiB };
  const memoryMiB = Number(memory);
  return Number.isFinite(memoryMiB) ? { name, memoryMiB } : null;
}

function nvidiaGpu(): { name: string; memoryMiB: number } | null {
  let out: string;
  try {
    out = execFileSync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader,nounits"], { encoding: "utf8", timeout: 5000 });
  } catch {
    return null; // no driver or no GPU: the CPU path is the answer, not an error
  }
  return gpuOfNvidiaSmi(out, Math.floor(os.totalmem() / 2 ** 20));
}

/**
 * Only CUDA on Linux counts as a GPU (on ARM64 after `snow-ocr install-cuda`,
 * because onnxruntime-node's arm64 binding has no CUDA: src/device/cuda-arm64.ts), and only the fixed-shape models run on it: with every model
 * on CUDA a 2-worker pool read 6.4 pages/min against 10.2 on the CPU, because
 * text lines come in many shapes. The others are left out on purpose:
 * - CoreML (macOS): on an M1 it made every engine slower (Indra about 1.1 s a
 *   page instead of 0.25 s, Paddle's document pipeline 11 to 31 s instead of 2
 *   to 3 s) and failed on dynamic input shapes.
 * - DirectML (Windows; ONNX Runtime has no CUDA there): on an RTX 3050 laptop
 *   Indra took 3.7 s a page instead of 1.2 s on the CPU, and Paddle's text
 *   detector failed on a MaxPool node, so Paddle lost 72% of a page's text
 *   without an error reaching the caller. DirectML also picks the integrated
 *   GPU first (5.8 s a page), and on the RTX it hung, unkillable, on the table
 *   model and the formula encoder. See bench/RESULTS.md.
 */
export function detectGpu(): GpuInfo | null {
  const backends = new Set(listSupportedBackends().map((b) => b.name));
  if (process.platform === "linux" && backends.has("cuda") && hasCudaProviderLibrary()) {
    const gpu = nvidiaGpu();
    return gpu ? { provider: "cuda", ...gpu } : null;
  }
  return null;
}

export function deviceProfile(mode: ReadMode, options: { gpu: boolean; workers?: number }): DeviceProfile {
  const cpuCount = os.availableParallelism();
  const totalMemoryMiB = Math.floor(os.totalmem() / 2 ** 20);
  const gpu = options.gpu ? detectGpu() : null;
  const byMemory = Math.floor((totalMemoryMiB - RESERVED_MEMORY_MIB) / WORKER_MEMORY_MIB[mode]);
  const byCpu = Math.floor(cpuCount / THREADS_PER_WORKER);
  const maxWorkers = options.workers ?? Math.max(1, Math.min(byMemory, byCpu));
  const gpuWorkers = gpu ? Math.min(maxWorkers, Math.max(0, Math.floor((gpu.memoryMiB - RESERVED_GPU_MIB) / GPU_WORKER_MIB))) : 0;
  return { cpuCount, totalMemoryMiB, gpu, maxWorkers, gpuWorkers, threadsPerWorker: Math.max(1, Math.min(MAX_THREADS_PER_WORKER, Math.floor(cpuCount / maxWorkers))) };
}
