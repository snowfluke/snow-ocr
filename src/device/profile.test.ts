import { expect, test } from "bun:test";
import { deviceProfile } from "./profile.ts";

test("one worker does not take every core", () => {
  const d = deviceProfile("document", { gpu: false, workers: 1 });
  expect(d.threadsPerWorker).toBeLessThanOrEqual(4);
  expect(d.threadsPerWorker).toBeGreaterThanOrEqual(1);
});

test("without a GPU no worker gets a GPU slot", () => {
  expect(deviceProfile("document", { gpu: false }).gpuWorkers).toBe(0);
});

test("workers share the cores", () => {
  const d = deviceProfile("quick", { gpu: false, workers: 2 });
  expect(d.threadsPerWorker * 2).toBeLessThanOrEqual(Math.max(2, d.cpuCount));
});
