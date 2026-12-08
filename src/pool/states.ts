// State machines of pool jobs and worker processes. Every status change goes
// through `transition`, which rejects any change the table does not list.
//
// Job:    queued -> running        pool assigns it to a ready worker
//         running -> done          worker sent job-done
//         running -> queued        worker crashed on the first attempt (one retry)
//         running -> failed        job-failed, crash on the retry, or page timeout
//         queued -> failed         pool: no worker can start (init-failed, or 3 workers in a row died before ready)
//         queued|running -> cancelled   caller aborted
//         Terminal: done, failed, cancelled.
//
// Worker: spawning -> ready        models loaded
//         ready -> busy            pool assigned a job
//         busy -> ready            job finished
//         ready -> stopping        idle timeout or pool close
//         stopping -> stopped      process exited
//         spawning|ready|busy -> crashed   process exited unexpectedly, or was killed
//         Terminal: stopped, crashed.

export type JobState = "queued" | "running" | "done" | "failed" | "cancelled";
export type WorkerState = "spawning" | "ready" | "busy" | "stopping" | "stopped" | "crashed";

const JOB: Record<JobState, readonly JobState[]> = {
  queued: ["running", "failed", "cancelled"],
  running: ["done", "queued", "failed", "cancelled"],
  done: [],
  failed: [],
  cancelled: [],
};

const WORKER: Record<WorkerState, readonly WorkerState[]> = {
  spawning: ["ready", "crashed"],
  ready: ["busy", "stopping", "crashed"],
  busy: ["ready", "crashed"],
  stopping: ["stopped", "crashed"],
  stopped: [],
  crashed: [],
};

function move<S extends string>(table: Record<S, readonly S[]>, what: string, from: S, to: S): S {
  if (!table[from].includes(to)) throw new Error(`illegal ${what} transition ${from} -> ${to}`);
  return to;
}

export const jobTransition = (from: JobState, to: JobState) => move(JOB, "job", from, to);
export const workerTransition = (from: WorkerState, to: WorkerState) => move(WORKER, "worker", from, to);
