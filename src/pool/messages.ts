// The messages between the pool and a worker process. Both sides import this
// file, so a change to the protocol is one edit that the type checker follows.
import type { ReadMode } from "../device/profile.ts";
import type { GpuProvider, SessionSettings } from "../engines/session.ts";
import type { Page, TextPage } from "../page/types.ts";

/** What every worker of a pool shares. */
export type PoolConfig = { mode: ReadMode; session: SessionSettings };

/** What a worker needs to start, passed as one JSON argument: the pool's config and whether this worker has the GPU. */
export type WorkerConfig = PoolConfig & { gpu: GpuProvider };

export type FileKind = "image" | "pdf";

/** What a job returns for each page: `pages` reads documents into Markdown (`recognizeDocument`), `lines` reads text lines (`recognize`). */
export type TaskResult = { pages: Page; lines: TextPage };
export type Task = keyof TaskResult;

/** A job is one file; `pdfPages` (numbers from 1) limits a PDF to those pages, so workers can share one PDF. */
export type ToWorker = { type: "job"; jobId: number; task: Task; kind: FileKind; bytes: Uint8Array; pdfPages?: readonly number[] } | { type: "stop" };

export type FromWorker =
  | { type: "ready" }
  | { type: "init-failed"; message: string }
  | { type: "gpu-fallback"; message: string }
  | { type: "page"; jobId: number; page: TaskResult[Task] }
  | { type: "job-done"; jobId: number }
  | { type: "job-failed"; jobId: number; message: string };
