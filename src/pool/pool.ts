// A pool of worker processes that grows with the queue and shrinks when idle.
//
// Processes, not threads: stopping a thread while onnxruntime-node runs can
// take the whole process down, while a child process can be killed alone.
// That is also how a hung page is ended and how a running job is cancelled.
import { fork, type ChildProcess } from "node:child_process";
import type { GpuInfo } from "../device/profile.ts";
import type { FileKind, FromWorker, PoolConfig, Task, TaskResult, ToWorker, WorkerConfig } from "./messages.ts";
import { jobTransition, workerTransition, type JobState, type WorkerState } from "./states.ts";
import { AwakeDeadline } from "./awake-deadline.ts";

/** A worker with nothing to do for this long is stopped, so an idle pool holds no models in memory. */
const IDLE_STOP_MS = 30_000;
/**
 * Longest wait, in time awake, for a worker's next page before it is killed and the job fails.
 * The slowest benchmark page took 44 s on an Apple M1, so this leaves room
 * for slower machines without letting a stuck page hold a worker forever.
 */
const PAGE_TIMEOUT_MS = 300_000;
/** Attempts per job: one retry after a worker crash. */
const MAX_ATTEMPTS = 2;
/** Workers in a row that may die before they are ready; then the waiting jobs fail instead of respawning forever. */
const MAX_FAILED_STARTS = 3;
/**
 * Longest wait, in time awake, for a new worker to load its models and report ready, before
 * it is killed and counts as a failed start. A first run downloads the models
 * (about 250 MB in document mode), so this allows a slow connection; a worker
 * that never reports ready had held a NakaNino run for 25 minutes.
 */
const START_TIMEOUT_MS = 600_000;

/**
 * Set in every worker process the pool starts. A standalone binary is one
 * executable for the command line and the workers, and reads this to start as
 * a worker (scripts/binary/build-binaries.ts).
 */
export const WORKER_ROLE_ENV = "SNOW_OCR_WORKER";

type Job = {
  id: number;
  task: Task;
  kind: FileKind;
  bytes: Uint8Array;
  /** The PDF pages to read, from 1; every page when absent. */
  pdfPages?: readonly number[];
  state: JobState;
  attempts: number;
  pages: TaskResult[Task][];
  failure?: string;
  resolve: (pages: TaskResult[Task][]) => void;
  reject: (e: Error) => void;
};

type Worker = {
  proc: ChildProcess;
  state: WorkerState;
  /** Whether this worker holds one of the pool's GPU slots. */
  gpu: boolean;
  job: Job | null;
  idleTimer?: ReturnType<typeof setTimeout>;
  pageTimer?: AwakeDeadline;
  startTimer?: AwakeDeadline;
};

/** GPU slots of a pool: how many workers may put their fixed-shape models on the GPU at once. */
export type GpuSlots = { provider: GpuInfo["provider"]; count: number } | null;

export type PoolNotice = { kind: "gpu-fallback"; message: string };

export class WorkerPool {
  private readonly queue: Job[] = [];
  private readonly workers = new Set<Worker>();
  private nextId = 1;
  private closing = false;
  /** Workers in a row that exited before they were ready. */
  private failedStarts = 0;
  /**
   * Whether a worker has reported ready, so the model files are in the cache. Until then the pool
   * starts one worker: workers that start together on an empty cache download the same files, and
   * one can load a file another is still writing ("protobuf parsing failed").
   * ponytail: costs one worker's start-up time before the others start; drop it when ppu-paddle-ocr
   * and ppu-indra-ocr write a downloaded model under a temporary name and rename it into place.
   */
  private modelsCached = false;

  private readonly script: string;
  private readonly config: PoolConfig;
  readonly maxWorkers: number;
  private readonly gpuSlots: GpuSlots;
  private readonly onNotice: (n: PoolNotice) => void;

  private readonly startTimeoutMs: number;

  /** `startTimeoutMs` is START_TIMEOUT_MS except in the pool's own tests. */
  constructor(script: string, config: PoolConfig, maxWorkers: number, gpuSlots: GpuSlots, onNotice: (n: PoolNotice) => void, startTimeoutMs = START_TIMEOUT_MS) {
    this.startTimeoutMs = startTimeoutMs;
    this.script = script;
    this.config = config;
    this.maxWorkers = maxWorkers;
    this.gpuSlots = gpuSlots;
    this.onNotice = onNotice;
  }

  run<T extends Task>(task: T, kind: FileKind, bytes: Uint8Array, signal?: AbortSignal, pdfPages?: readonly number[]): Promise<TaskResult[T][]> {
    if (this.closing) return Promise.reject(new Error("the pool is closed"));
    return new Promise((resolve, reject) => {
      // The worker answers a `task` job only with that task's pages (worker.ts), so the pages are TaskResult[T].
      const job: Job = { id: this.nextId++, task, kind, bytes, pdfPages, state: "queued", attempts: 0, pages: [], resolve: resolve as Job["resolve"], reject };
      if (signal?.aborted) return reject(signal.reason);
      signal?.addEventListener("abort", () => this.cancel(job, signal.reason), { once: true });
      this.queue.push(job);
      this.pump();
    });
  }

  /** Lets queued and running jobs finish, then stops every worker. */
  async close(): Promise<void> {
    this.closing = true;
    while (this.queue.length || [...this.workers].some((w) => w.state === "busy" || w.state === "spawning")) {
      await new Promise((r) => setTimeout(r, 50));
    }
    await Promise.all([...this.workers].map((w) => this.stop(w)));
  }

  private live(): Worker[] {
    return [...this.workers].filter((w) => w.state !== "stopped" && w.state !== "crashed");
  }

  private pump(): void {
    for (const job of this.queue.filter((j) => j.state === "queued")) {
      // GPU workers read a page faster, so they take the next job first.
      const ready = this.live().filter((x) => x.state === "ready");
      const w = ready.find((x) => x.gpu) ?? ready[0];
      if (!w) break;
      this.assign(w, job);
    }
    const waiting = this.queue.filter((j) => j.state === "queued").length;
    const spawning = this.live().filter((w) => w.state === "spawning").length;
    const limit = this.modelsCached ? this.maxWorkers : 1;
    for (let i = spawning; i < waiting && this.live().length < limit; i++) this.spawn();
  }

  private assign(w: Worker, job: Job): void {
    clearTimeout(w.idleTimer);
    job.state = jobTransition(job.state, "running");
    job.attempts++;
    w.state = workerTransition(w.state, "busy");
    w.job = job;
    this.armPageTimer(w);
    w.proc.send({ type: "job", jobId: job.id, task: job.task, kind: job.kind, bytes: job.bytes, pdfPages: job.pdfPages } satisfies ToWorker);
  }

  private armPageTimer(w: Worker): void {
    w.pageTimer?.stop();
    w.pageTimer = new AwakeDeadline(PAGE_TIMEOUT_MS, () => {
      if (w.job) w.job.failure = `no page after ${PAGE_TIMEOUT_MS / 1000} s; the worker was stopped`;
      w.proc.kill("SIGKILL");
    });
  }

  private spawn(): void {
    // A worker takes a free GPU slot; a slot frees when its worker stops or crashes.
    const gpu = this.gpuSlots !== null && this.live().filter((x) => x.gpu).length < this.gpuSlots.count;
    const config: WorkerConfig = { ...this.config, gpu: gpu ? this.gpuSlots!.provider : null };
    const proc = fork(this.script, [JSON.stringify(config)], {
      env: { ...process.env, [WORKER_ROLE_ENV]: "1" },
      serialization: "advanced",
      stdio: ["ignore", 2, 2, "ipc"],
    });
    const w: Worker = { proc, state: "spawning", gpu, job: null };
    w.startTimer = new AwakeDeadline(this.startTimeoutMs, () => proc.kill());
    this.workers.add(w);
    proc.on("message", (m: FromWorker) => this.onMessage(w, m));
    proc.on("exit", () => this.onExit(w));
  }

  private onMessage(w: Worker, m: FromWorker): void {
    switch (m.type) {
      case "ready":
        w.startTimer?.stop();
        this.failedStarts = 0;
        this.modelsCached = true;
        w.state = workerTransition(w.state, "ready");
        this.idle(w);
        return this.pump();
      case "init-failed":
        // Every worker would fail the same way, so the waiting jobs fail now instead of respawning forever.
        for (const job of this.queue.filter((j) => j.state === "queued")) this.finish(job, "failed", new Error(`worker could not start: ${m.message}`));
        return;
      case "gpu-fallback":
        return this.onNotice({ kind: "gpu-fallback", message: m.message });
      case "page":
        if (w.job?.id === m.jobId) w.job.pages.push(m.page);
        return this.armPageTimer(w);
      case "job-done":
      case "job-failed": {
        const job = w.job;
        w.pageTimer?.stop();
        w.job = null;
        w.state = workerTransition(w.state, "ready");
        if (job && job.state === "running") {
          if (m.type === "job-done") this.finish(job, "done");
          else this.finish(job, "failed", new Error(m.message));
        }
        this.idle(w);
        return this.pump();
      }
    }
  }

  private onExit(w: Worker): void {
    clearTimeout(w.idleTimer);
    w.pageTimer?.stop();
    w.startTimer?.stop();
    if (w.state === "spawning" && ++this.failedStarts >= MAX_FAILED_STARTS) {
      this.failedStarts = 0;
      for (const job of this.queue.filter((j) => j.state === "queued")) {
        this.finish(job, "failed", new Error(`${MAX_FAILED_STARTS} worker processes in a row exited, or were stopped after ${this.startTimeoutMs / 1000} s, before they were ready`));
      }
    }
    w.state = workerTransition(w.state, w.state === "stopping" ? "stopped" : "crashed");
    this.workers.delete(w);
    const job = w.job;
    w.job = null;
    if (job && job.state === "running") {
      if (job.failure || job.attempts >= MAX_ATTEMPTS) this.finish(job, "failed", new Error(job.failure ?? "the worker process crashed twice on this file"));
      else {
        job.state = jobTransition(job.state, "queued");
        job.pages = [];
      }
    }
    if (!this.closing || this.queue.length) this.pump();
  }

  private idle(w: Worker): void {
    clearTimeout(w.idleTimer);
    w.idleTimer = setTimeout(() => void this.stop(w), IDLE_STOP_MS);
  }

  private stop(w: Worker): Promise<void> {
    if (w.state !== "ready") return Promise.resolve();
    w.state = workerTransition(w.state, "stopping");
    return new Promise((resolve) => {
      w.proc.once("exit", () => resolve());
      w.proc.send({ type: "stop" } satisfies ToWorker);
    });
  }

  private cancel(job: Job, reason: unknown): void {
    if (job.state === "queued") return this.finish(job, "cancelled", reason instanceof Error ? reason : new Error("cancelled"));
    if (job.state !== "running") return;
    const w = [...this.workers].find((x) => x.job === job);
    this.finish(job, "cancelled", reason instanceof Error ? reason : new Error("cancelled"));
    w?.proc.kill("SIGKILL"); // inference cannot be interrupted inside the process
  }

  private finish(job: Job, to: "done" | "failed" | "cancelled", error?: Error): void {
    job.state = jobTransition(job.state, to);
    const i = this.queue.indexOf(job);
    if (i >= 0) this.queue.splice(i, 1);
    if (to === "done") job.resolve(job.pages);
    else job.reject(error!);
  }
}
