// Entry point of one worker process: loads the engines once, then reads the
// files the pool sends, one at a time.
import { closeEngines, openEngines, type Engines } from "../read/page-reader.ts";
import { readFile } from "../read/file-reader.ts";
import { readLinesFile } from "../read/line-reader.ts";
import type { FromWorker, ToWorker, WorkerConfig } from "./messages.ts";

const send = (m: FromWorker) => process.send!(m);
// The config is the last argument: a standalone binary that runs itself as a
// worker gets extra arguments before it (scripts/binary/build-binaries.ts).
const config: WorkerConfig = JSON.parse(process.argv.at(-1)!);

async function runJob(engines: Engines, m: Extract<ToWorker, { type: "job" }>) {
  try {
    const pages = m.task === "lines" ? readLinesFile(engines.indra, m.kind, m.bytes, m.pdfPages) : readFile(engines, m.kind, m.bytes, m.pdfPages);
    for await (const page of pages) send({ type: "page", jobId: m.jobId, page });
    send({ type: "job-done", jobId: m.jobId });
  } catch (e) {
    send({ type: "job-failed", jobId: m.jobId, message: e instanceof Error ? e.message : String(e) });
  }
}

let engines: Engines;
try {
  engines = await openEngines(
    config.mode,
    { ...config.session, onSessionFallback: (e) => send({ type: "gpu-fallback", message: String(e) }) },
    config.gpu,
  );
} catch (e) {
  send({ type: "init-failed", message: e instanceof Error ? e.message : String(e) });
  process.exit(1);
}

// One job at a time: the pool never sends a second job before job-done or job-failed.
let queue = Promise.resolve();
process.on("message", (m: ToWorker) => {
  if (m.type === "job") queue = queue.then(() => runJob(engines, m));
  else queue = queue.then(async () => {
    await closeEngines(engines);
    process.exit(0);
  });
});
send({ type: "ready" });
