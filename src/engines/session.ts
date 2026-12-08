// ONNX Runtime session options for every engine, from the device profile.
import * as ort from "onnxruntime-node";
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
 * The GPU provider a worker puts its fixed-shape models on (layout at
 * 800 x 800, UVDoc), or null for a CPU-only worker.
 * Fixed shapes matter: CUDA searches for a convolution method per new input
 * shape, so models fed text lines of many widths ran slower than on the CPU.
 */
export type GpuProvider = GpuInfo["provider"] | null;

/** Session options for a fixed-shape model: the GPU when the worker has one. */
export function fixedShapeSession(session: SessionSettings, gpu: GpuProvider): SessionSettings {
  return gpu ? { ...session, executionProviders: [gpu] } : session;
}

/** CPU settings for every model; a GPU worker moves only its fixed-shape models (see `GpuProvider`). */
export function sessionSettings(device: DeviceProfile): SessionSettings {
  return {
    executionProviders: ["cpu"],
    intraOpNumThreads: device.threadsPerWorker,
    interOpNumThreads: 1,
    extra: NO_SPINNING,
  };
}

/**
 * Opens a fixed-shape model on the worker's GPU, or on the CPU when it has
 * none or the GPU session fails (reported through onSessionFallback).
 */
export async function openFixedShape(model: string | Uint8Array, session: EngineSession, gpu: GpuProvider): Promise<ort.InferenceSession> {
  const { onSessionFallback, ...cpu } = session;
  if (gpu) {
    try {
      return await ort.InferenceSession.create(model as never, fixedShapeSession(cpu, gpu));
    } catch (error) {
      onSessionFallback(error);
    }
  }
  return ort.InferenceSession.create(model as never, cpu);
}
