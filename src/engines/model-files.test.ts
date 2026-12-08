import { afterAll, afterEach, expect, test } from "bun:test";
import { rm } from "node:fs/promises";
import path from "node:path";
import { modelPath } from "./model-files.ts";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const BODY = new TextEncoder().encode("model bytes");
const SHA = new Bun.CryptoHasher("sha256").update(BODY).digest("hex");
let written: string | null = null;
afterAll(async () => {
  if (written) await rm(path.dirname(written), { recursive: true, force: true });
});

test("rejects a download whose SHA-256 differs", async () => {
  globalThis.fetch = (async () => new Response(new TextEncoder().encode("other bytes"))) as unknown as typeof fetch;
  await expect(modelPath({ url: `https://example.test/${crypto.randomUUID()}/m.onnx`, sha256: SHA })).rejects.toThrow("SHA-256");
});

test("retries a dropped connection and returns the verified file", async () => {
  let calls = 0;
  globalThis.fetch = (async () => {
    if (++calls === 1) throw new Error("connection reset");
    return new Response(BODY);
  }) as unknown as typeof fetch;
  const file = await modelPath({ url: `https://example.test/${crypto.randomUUID()}/m.onnx`, sha256: SHA });
  written = file;
  expect(await Bun.file(file).text()).toBe("model bytes");
  expect(calls).toBe(2);
}, 10000);
