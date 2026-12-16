// A worker that loads no models, for pool tests. The job's bytes say what to do:
// "ok" sends one page, "fail" reports a failure, "crash" exits, "slow" waits
// 300 ms before answering. Pages carry the worker's pid and GPU setting, so a
// test can count processes and GPU workers, and in `timings` the times the
// worker started and reported ready.
import type { FromWorker, ToWorker, WorkerConfig } from "../messages.ts";

const send = (m: FromWorker) => process.send!(m);
const startedAt = Date.now();
let readyAt = 0;
// "die-at-start" in the config argument: exit before ready, as a worker with a broken install would.
if (process.argv.at(-1)?.includes("die-at-start")) process.exit(1);
// "hang-at-start": never report ready, as a worker stuck loading its models would.
if (process.argv.at(-1)?.includes("hang-at-start")) setInterval(() => {}, 1000);
// "slow-start": report ready after 300 ms, as a worker that loads its models would.
if (process.argv.at(-1)?.includes("slow-start")) await new Promise((r) => setTimeout(r, 300));
const config: WorkerConfig = JSON.parse(process.argv.at(-1)!);
process.on("message", async (m: ToWorker) => {
  if (m.type === "stop") process.exit(0);
  const what = new TextDecoder().decode(m.bytes);
  if (what === "crash") process.exit(1);
  if (what === "fail") return send({ type: "job-failed", jobId: m.jobId, message: "bad file" });
  if (what === "slow") await new Promise((r) => setTimeout(r, 300));
  const page = { blocks: [], markdown: `pid ${process.pid} gpu ${config.gpu}`, source: "indra", rotation: 0, width: 1, height: 1, timings: { startedAt, readyAt } } as const;
  send({ type: "page", jobId: m.jobId, page: { ...page, blocks: [] } });
  send({ type: "job-done", jobId: m.jobId });
});
if (!process.argv.at(-1)?.includes("hang-at-start")) {
  readyAt = Date.now();
  send({ type: "ready" });
}
