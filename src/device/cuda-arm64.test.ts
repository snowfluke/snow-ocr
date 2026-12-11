import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { InferenceSession, Tensor } from "onnxruntime-node";
import { CONVOLUTION_MODEL, CONVOLUTION_OUTPUT, driverIsOlder, librariesNotFound, replaceEntries } from "./cuda-arm64.ts";

test("replacing a file that is hard-linked from a cache leaves the cache's copy unchanged", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "snow-ocr-cuda-arm64-"));
  try {
    const cache = path.join(root, "cache");
    const dest = path.join(root, "dest");
    const staged = path.join(root, "staged");
    for (const d of [cache, dest, staged]) mkdirSync(d);
    writeFileSync(path.join(cache, "onnxruntime_binding.node"), "cpu build");
    linkSync(path.join(cache, "onnxruntime_binding.node"), path.join(dest, "onnxruntime_binding.node"));
    writeFileSync(path.join(dest, "kept.txt"), "kept");
    writeFileSync(path.join(staged, "onnxruntime_binding.node"), "cuda build");
    writeFileSync(path.join(staged, "libonnxruntime_providers_cuda.so"), "provider");

    replaceEntries(staged, dest);

    expect(readFileSync(path.join(dest, "onnxruntime_binding.node"), "utf8")).toBe("cuda build");
    expect(readFileSync(path.join(dest, "libonnxruntime_providers_cuda.so"), "utf8")).toBe("provider");
    expect(readFileSync(path.join(dest, "kept.txt"), "utf8")).toBe("kept");
    expect(readFileSync(path.join(cache, "onnxruntime_binding.node"), "utf8")).toBe("cpu build");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("ldd output: the libraries not found, each once", () => {
  const ldd = [
    "\tlinux-vdso.so.1 (0x0000ffff9a2d0000)",
    "\tlibcublasLt.so.13 => not found",
    "\tlibcublas.so.13 => not found",
    "\tlibcudnn.so.9 => not found",
    "\tlibstdc++.so.6 => /lib/aarch64-linux-gnu/libstdc++.so.6 (0x0000ffff88c00000)",
    "\tlibcudnn.so.9 => not found",
  ].join("\n");
  expect(librariesNotFound(ldd)).toEqual(["libcublasLt.so.13", "libcublas.so.13", "libcudnn.so.9"]);
  expect(librariesNotFound("\tlibc.so.6 => /lib/aarch64-linux-gnu/libc.so.6 (0x0000ffff8e000000)")).toEqual([]);
});

test("driver versions compare part by part", () => {
  expect(driverIsOlder("580.95.05", "580.142")).toBe(true);
  expect(driverIsOlder("580.126.09", "580.142")).toBe(true);
  expect(driverIsOlder("580.142", "580.142")).toBe(false);
  expect(driverIsOlder("580.173.02", "580.142")).toBe(false);
  expect(driverIsOlder("595.58.03", "580.142")).toBe(false);
});

test("the test convolution model is valid: it runs on the CPU and gives the stated output", async () => {
  const session = await InferenceSession.create(Buffer.from(CONVOLUTION_MODEL, "base64"), { executionProviders: ["cpu"] });
  const y = await session.run({ x: new Tensor("float32", Float32Array.from({ length: 16 }, (_, i) => i), [1, 1, 4, 4]) });
  expect(Array.from(y.y!.data as Float32Array)).toEqual([...CONVOLUTION_OUTPUT]);
});
