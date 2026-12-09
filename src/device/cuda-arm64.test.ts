import { expect, test } from "bun:test";
import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { replaceEntries } from "./cuda-arm64.ts";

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
