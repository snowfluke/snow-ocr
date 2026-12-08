import { expect, test } from "bun:test";
import { SnowOcrService } from "./snow-ocr-service.ts";

test("rejects a mode it does not know", () => {
  expect(() => new SnowOcrService({ mode: "fast" as never })).toThrow('mode must be "document" or "quick"');
});

test("rejects a thread count below one", () => {
  expect(() => new SnowOcrService({ threads: 0 })).toThrow("threads must be a whole number");
});

test("refuses to read before initialize", async () => {
  await expect(new SnowOcrService().recognizeDocument(new Uint8Array([1]))).rejects.toThrow("call initialize() first");
  await expect(new SnowOcrService().recognize(new Uint8Array([1]))).rejects.toThrow("call initialize() first");
});
