import { expect, test } from "bun:test";
import { deviceProfile, gpuOfNvidiaSmi } from "./profile.ts";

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

test("a GPU that shares the system memory gets the system memory", () => {
  expect(gpuOfNvidiaSmi("NVIDIA GB10, [N/A]\n", 122_000)).toEqual({ name: "NVIDIA GB10", memoryMiB: 122_000 });
  expect(gpuOfNvidiaSmi("NVIDIA GB10, Not Supported\n", 122_000)).toEqual({ name: "NVIDIA GB10", memoryMiB: 122_000 });
  expect(gpuOfNvidiaSmi("NVIDIA GeForce RTX 3050 Laptop GPU, 4096\n", 122_000)).toEqual({ name: "NVIDIA GeForce RTX 3050 Laptop GPU", memoryMiB: 4096 });
  expect(gpuOfNvidiaSmi("", 122_000)).toBeNull();
});
