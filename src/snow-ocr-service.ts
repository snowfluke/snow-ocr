// The in-process entry point: the engines load in the calling process and
// read one file at a time, with no worker pool. For a caller that runs its own
// processes, such as a benchmark harness or a job queue with one reader per
// worker. Most callers want SnowOcr (snow-ocr.ts), which sizes a pool itself.
import { deviceProfile, readModeOf, type DeviceProfile, type ReadMode } from "./device/profile.ts";
import { sessionSettings } from "./engines/session.ts";
import { fileOf, type FileInput } from "./file-input.ts";
import type { Page, TextPage } from "./page/types.ts";
import type { FileKind } from "./pool/messages.ts";
import type { PoolNotice } from "./pool/pool.ts";
import { closeEngines, openEngines, type Engines } from "./read/page-reader.ts";
import { readFile } from "./read/file-reader.ts";
import { readLinesFile } from "./read/line-reader.ts";

export type SnowOcrServiceOptions = {
  /** As for SnowOcr: `document` (default) or `quick`. */
  mode?: ReadMode;
  /** ONNX threads per model. Default: the device profile's value for one worker (at most 4). */
  threads?: number;
  /** Put the fixed-shape models on a detected CUDA GPU (Linux x64 only). Default true. */
  gpu?: boolean;
  /** Called when something degrades without failing, such as a GPU provider falling back to the CPU. */
  onNotice?: (n: PoolNotice) => void;
};

export class SnowOcrService {
  readonly mode: ReadMode;
  private readonly options: SnowOcrServiceOptions;
  private engines: Engines | null = null;
  /** Reads run one after another: the engines keep per-page state. */
  private queue: Promise<unknown> = Promise.resolve();
  private profile: DeviceProfile | null = null;

  constructor(options: SnowOcrServiceOptions = {}) {
    this.mode = readModeOf(options.mode);
    if (options.threads !== undefined && !(Number.isInteger(options.threads) && options.threads >= 1)) {
      throw new TypeError(`threads must be a whole number of at least 1, got ${options.threads}`);
    }
    this.options = options;
  }

  /** The machine as detected, after initialize. */
  get device(): DeviceProfile {
    if (!this.profile) throw new Error("call initialize() first");
    return this.profile;
  }

  /** Loads the models; fetches snow-ocr's own model files on first use. */
  async initialize(): Promise<void> {
    if (this.engines) return;
    const device = deviceProfile(this.mode, { gpu: this.options.gpu ?? true, workers: 1 });
    const session = { ...sessionSettings(device), intraOpNumThreads: this.options.threads ?? device.threadsPerWorker };
    const notice = this.options.onNotice ?? (() => {});
    const gpu = device.gpu && device.gpuWorkers > 0 ? device.gpu.provider : null;
    this.engines = await openEngines(this.mode, { ...session, onSessionFallback: (e) => notice({ kind: "gpu-fallback", message: String(e) }) }, gpu);
    this.profile = device;
  }

  /**
   * Reads an image (one page) or a PDF (every page) as text lines, each with
   * its box and confidence, with no layout or Markdown. The same in both
   * modes; in quick mode ArbDR loads on the first bent photo.
   */
  recognize(input: FileInput): Promise<TextPage[]> {
    return this.enqueue(input, (engines, kind, bytes) => readLinesFile(engines, kind, bytes));
  }

  /** Reads an image (one page) or a PDF (every page) as document pages: blocks in reading order and Markdown. */
  recognizeDocument(input: FileInput): Promise<Page[]> {
    return this.enqueue(input, (engines, kind, bytes) => readFile(engines, kind, bytes));
  }

  /** @deprecated Use recognizeDocument(), the same read under the name ppu-paddle-ocr uses. */
  read(input: FileInput): Promise<Page[]> {
    return this.recognizeDocument(input);
  }

  private async enqueue<T>(input: FileInput, pagesOf: (engines: Engines, kind: FileKind, bytes: Uint8Array) => AsyncGenerator<T>): Promise<T[]> {
    const engines = this.engines;
    if (!engines) throw new Error("call initialize() first");
    const { kind, bytes } = await fileOf(input);
    const run = this.queue.then(async () => {
      const pages: T[] = [];
      for await (const page of pagesOf(engines, kind, bytes)) pages.push(page);
      return pages;
    });
    this.queue = run.catch(() => {});
    return run;
  }

  /** Waits for running reads, then releases the models. */
  async destroy(): Promise<void> {
    const engines = this.engines;
    if (!engines) return;
    this.engines = null;
    await this.queue;
    await closeEngines(engines);
  }
}
