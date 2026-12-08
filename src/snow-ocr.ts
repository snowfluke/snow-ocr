// The pool entry point. One call sets everything up from the machine:
// device, pool size, threads. Files go in; document pages or text lines come out. For one process
// without a pool, see snow-ocr-service.ts.
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fileOf, type FileInput } from "./file-input.ts";
import { deviceProfile, readModeOf, type DeviceProfile, type ReadMode } from "./device/profile.ts";
import { sessionSettings } from "./engines/session.ts";
import type { Page, TextPage } from "./page/types.ts";
import type { Task, TaskResult } from "./pool/messages.ts";
import { countPdfPages } from "ppu-paddle-ocr/pdf";
import { pdfPageRuns } from "./pool/pdf-split.ts";
import { WorkerPool, type PoolNotice } from "./pool/pool.ts";

export type SnowOcrOptions = {
  /**
   * `document` (default): layout, tables and formulas from Paddle, text lines
   * from Indra and Paddle. `quick`: Indra alone, several times faster per page.
   */
  mode?: ReadMode;
  /** Worker processes. Default: as many as the CPU cores and memory allow. */
  workers?: number;
  /**
   * Use a detected NVIDIA GPU through CUDA (Linux x64 only) for the fixed-shape
   * models: Paddle's layout model and ArbDR. Default true.
   */
  gpu?: boolean;
  /** Called when something degrades without failing, such as a GPU provider falling back to the CPU. */
  onNotice?: (n: PoolNotice) => void;
};

/** The worker next to this file: worker.ts when run from source, worker.js in the built package. */
let workerScript = fileURLToPath(new URL(`./pool/worker${path.extname(fileURLToPath(import.meta.url))}`, import.meta.url));

/**
 * Makes pools created after this call start `script` as their workers. A
 * standalone binary passes itself, because it holds no worker file; its entry
 * starts the worker when the pool's WORKER_ROLE_ENV is set. Not exported from
 * the package index.
 */
export function useWorkerScript(script: string): void {
  workerScript = script;
}

export class SnowOcr {
  // Plain fields, not constructor parameter properties: Node's built-in
  // TypeScript support does not accept those.
  private readonly pool: WorkerPool;
  /** The machine as detected, and the pool size chosen for it. */
  readonly device: DeviceProfile;
  readonly mode: ReadMode;

  private constructor(pool: WorkerPool, device: DeviceProfile, mode: ReadMode) {
    this.pool = pool;
    this.device = device;
    this.mode = mode;
  }

  static create(options: SnowOcrOptions = {}): SnowOcr {
    const mode = readModeOf(options.mode);
    if (options.workers !== undefined && !(Number.isInteger(options.workers) && options.workers >= 1)) {
      throw new TypeError(`workers must be a whole number of at least 1, got ${options.workers}`);
    }
    const device = deviceProfile(mode, { gpu: options.gpu ?? true, workers: options.workers });
    const gpuSlots = device.gpu && device.gpuWorkers > 0 ? { provider: device.gpu.provider, count: device.gpuWorkers } : null;
    const pool = new WorkerPool(workerScript, { mode, session: sessionSettings(device) }, device.maxWorkers, gpuSlots, options.onNotice ?? (() => {}));
    return new SnowOcr(pool, device, mode);
  }

  /**
   * Reads an image (one page) or a PDF (every page) as text lines, each with
   * its box and confidence, with no layout or Markdown: for screenshots,
   * cards, forms and other images that are not document pages. The same in
   * both modes; in quick mode a worker loads ArbDR on its first bent photo.
   */
  recognize(input: FileInput, options: { signal?: AbortSignal } = {}): Promise<TextPage[]> {
    return this.runFile("lines", input, options.signal);
  }

  /** Reads an image (one page) or a PDF (every page) as document pages: blocks in reading order and Markdown. */
  recognizeDocument(input: FileInput, options: { signal?: AbortSignal } = {}): Promise<Page[]> {
    return this.runFile("pages", input, options.signal);
  }

  /** @deprecated Use recognizeDocument(), the same read under the name ppu-paddle-ocr uses. */
  read(input: FileInput, options: { signal?: AbortSignal } = {}): Promise<Page[]> {
    return this.recognizeDocument(input, options);
  }

  private async runFile<T extends Task>(task: T, input: FileInput, signal: AbortSignal | undefined): Promise<TaskResult[T][]> {
    const { kind, bytes } = await fileOf(input);
    // A PDF is shared between the workers, a run of pages to each (pdf-split.ts).
    const runs = kind === "pdf" && this.device.maxWorkers > 1 ? pdfPageRuns(await countPdfPages(bytes), this.device.maxWorkers) : [];
    if (runs.length < 2) return this.pool.run(task, kind, bytes, signal);
    // One failed run fails the file, and the runs still waiting are cancelled.
    const stop = new AbortController();
    const onAbort = () => stop.abort(signal?.reason);
    signal?.addEventListener("abort", onAbort, { once: true });
    try {
      const parts = await Promise.all(
        runs.map((pages) =>
          this.pool.run(task, kind, bytes, stop.signal, pages).catch((e: unknown) => {
            stop.abort(e);
            throw e;
          }),
        ),
      );
      return parts.flat() as TaskResult[T][];
    } finally {
      signal?.removeEventListener("abort", onAbort);
    }
  }

  /** Lets running reads finish, then stops the worker processes. */
  close(): Promise<void> {
    return this.pool.close();
  }
}
