// Guards the one private ppu-paddle-ocr method the GPU placement wraps.
import { expect, test } from "bun:test";
import { PaddleOcrService } from "ppu-paddle-ocr";
import { placeOnGpu } from "./paddle.ts";
import type { EngineSession } from "./session.ts";

const session: EngineSession = { executionProviders: ["cpu"], intraOpNumThreads: 1, interOpNumThreads: 1, extra: { session: { intra_op: { allow_spinning: "0" } } }, onSessionFallback: () => {} };

test("ppu-paddle-ocr still opens models through _createSession", () => {
  const service = new PaddleOcrService({});
  expect(typeof (service as unknown as { _createSession?: unknown })._createSession).toBe("function");
});

test("only the listed models go to the GPU factory", async () => {
  const service = new PaddleOcrService({});
  const gpuModel = new ArrayBuffer(8);
  const seen: string[] = [];
  (service as unknown as { _createSession: (d: Uint8Array) => Promise<unknown> })._createSession = async () => (seen.push("ppu"), null);
  const placed = placeOnGpu(service, new Set([gpuModel]), { ...session, onSessionFallback: () => void seen.push("fallback") }, "cuda");
  const factory = (service as unknown as { _createSession: (d: Uint8Array) => Promise<unknown> })._createSession;
  await factory(new Uint8Array(new ArrayBuffer(8)));
  expect(seen).toEqual(["ppu"]);
  await factory(new Uint8Array(gpuModel)).catch(() => {}); // not a model: the CUDA and CPU opens both fail
  expect(placed.has(gpuModel)).toBe(true);
});
