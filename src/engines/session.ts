// ONNX Runtime session options for every engine, from the device profile.
import type { DeviceProfile, GpuInfo } from "../device/profile.ts";

/** The part of the session options that crosses into a worker process. */
export type SessionSettings = {
  executionProviders: string[];
  intraOpNumThreads: number;
  interOpNumThreads: number;
  /** ONNX Runtime session config entries. */
  extra: { session: { intra_op: { allow_spinning: "0" } } };
};

/**
 * Idle ONNX threads wait without spinning. Spinning threads count as busy, so
 * they take cores from the other workers: at 4 threads one worker used 7.48
 * CPU s a page without spinning against 9.80 with it, at the same 2.45 s wall
 * (bench/run-assisted.ts, SPIN=0, 13 pages).
 */
const NO_SPINNING = { session: { intra_op: { allow_spinning: "0" } } } as const;

/**
 * Options as the engines take them. `onSessionFallback` is told when the GPU
 * provider failed and the engine fell back to the CPU, so the slowdown is
 * reported instead of silent.
 */
export type EngineSession = SessionSettings & { onSessionFallback: (error: unknown) => void };

/**
 * The GPU provider a worker puts its fixed-shape models on (Paddle's layout
 * model and ArbDR's three stages, src/engines/paddle.ts), or null for a
 * CPU-only worker.
 * Fixed shapes matter: CUDA searches for a convolution method per new input
 * shape, so models fed text lines of many widths ran slower than on the CPU.
 */
export type GpuProvider = GpuInfo["provider"] | null;

/** CPU settings for every model; a GPU worker moves only its fixed-shape models (see `GpuProvider`). */
export function sessionSettings(device: DeviceProfile): SessionSettings {
  return {
    executionProviders: ["cpu"],
    intraOpNumThreads: device.threadsPerWorker,
    interOpNumThreads: 1,
    extra: NO_SPINNING,
  };
}
