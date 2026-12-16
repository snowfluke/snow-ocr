import { describe, expect, test } from "bun:test";
import { fileURLToPath } from "node:url";
import type { PoolConfig } from "./messages.ts";
import { WorkerPool } from "./pool.ts";
import { jobTransition, workerTransition } from "./states.ts";

// fileURLToPath, not .pathname: on Windows .pathname gives "/C:/...", which is not a file path.
const FAKE = fileURLToPath(new URL("./fixtures/fake-worker.ts", import.meta.url));
const config: PoolConfig = { mode: "quick", session: { executionProviders: ["cpu"], intraOpNumThreads: 1, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" } } } } };
const bytes = (s: string) => new TextEncoder().encode(s);
const pool = (max: number) => new WorkerPool(FAKE, config, max, null, () => {});

describe("WorkerPool", () => {
  test("returns the pages a worker sends", async () => {
    const p = pool(1);
    const pages = await p.run("pages", "image", bytes("ok"));
    expect(pages).toHaveLength(1);
    expect(pages[0].markdown).toStartWith("pid ");
    await p.close();
  });

  test("grows to the limit and no further", async () => {
    const p = pool(2);
    const pages = await Promise.all(Array.from({ length: 6 }, () => p.run("pages", "image", bytes("slow"))));
    const pids = new Set(pages.map((x) => x[0].markdown));
    expect(pids.size).toBe(2);
    await p.close();
  });

  test("rejects a job the worker reports as failed, and keeps working", async () => {
    const p = pool(1);
    await expect(p.run("pages", "image", bytes("fail"))).rejects.toThrow("bad file");
    expect(await p.run("pages", "image", bytes("ok"))).toHaveLength(1);
    await p.close();
  });

  test("retries once after a crash, then fails the job", async () => {
    const p = pool(1);
    await expect(p.run("pages", "image", bytes("crash"))).rejects.toThrow("crashed twice");
    expect(await p.run("pages", "image", bytes("ok"))).toHaveLength(1);
    await p.close();
  });

  test("fails waiting jobs after workers keep dying before they are ready", async () => {
    const dying = { ...config, session: { ...config.session, executionProviders: ["die-at-start"] } };
    const p = new WorkerPool(FAKE, dying, 1, null, () => {});
    await expect(p.run("pages", "image", bytes("ok"))).rejects.toThrow("before they were ready");
  });

  test("stops workers that never report ready, then fails the waiting jobs", async () => {
    const hanging = { ...config, session: { ...config.session, executionProviders: ["hang-at-start"] } };
    const p = new WorkerPool(FAKE, hanging, 1, null, () => {}, 300);
    await expect(p.run("pages", "image", bytes("ok"))).rejects.toThrow("before they were ready");
  });

  // On an empty model cache, workers that start together download the same model files, and one
  // can load a file another is still writing ("protobuf parsing failed"; CI on 2026-12-16).
  test("starts one worker, and more only after it is ready", async () => {
    const slow = { ...config, session: { ...config.session, executionProviders: ["slow-start"] } };
    const p = new WorkerPool(FAKE, slow, 3, null, () => {});
    const pages = await Promise.all(Array.from({ length: 3 }, () => p.run("pages", "image", bytes("slow"))));
    const workers = [...new Map(pages.map((x) => [x[0].markdown, x[0].timings])).values()].sort((a, b) => a.startedAt - b.startedAt);
    expect(workers.length).toBeGreaterThan(1);
    expect(workers[1].startedAt).toBeGreaterThanOrEqual(workers[0].readyAt);
    await p.close();
  });

  test("gives the GPU to no more workers than it has slots", async () => {
    const p = new WorkerPool(FAKE, config, 3, { provider: "cuda", count: 1 }, () => {});
    const pages = await Promise.all(Array.from({ length: 9 }, () => p.run("pages", "image", bytes("slow"))));
    const workers = new Map(pages.map((x) => [x[0].markdown.split(" ")[1], x[0].markdown.endsWith("gpu cuda")]));
    expect(workers.size).toBe(3);
    expect([...workers.values()].filter(Boolean)).toHaveLength(1);
    await p.close();
  });

  test("cancels a queued job without running it", async () => {
    const p = pool(1);
    const ac = new AbortController();
    const first = p.run("pages", "image", bytes("slow"));
    const second = p.run("pages", "image", bytes("ok"), ac.signal);
    ac.abort(new Error("stop"));
    await expect(second).rejects.toThrow("stop");
    expect(await first).toHaveLength(1);
    await p.close();
  });
});

describe("state tables", () => {
  test("allow listed transitions", () => {
    expect(jobTransition("queued", "running")).toBe("running");
    expect(workerTransition("busy", "ready")).toBe("ready");
  });
  test("reject transitions the table does not list", () => {
    expect(() => jobTransition("done", "running")).toThrow("illegal job transition");
    expect(() => workerTransition("stopped", "ready")).toThrow("illegal worker transition");
    expect(() => workerTransition("spawning", "busy")).toThrow();
  });
});
