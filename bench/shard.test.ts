import { expect, test } from "bun:test";
import { shard } from "./load-cache.ts";

test("shards split a list into disjoint parts that cover it", () => {
  const items = Array.from({ length: 10 }, (_, i) => i);
  const parts = [0, 1, 2].map((k) => shard(items, `${k}/3`));
  expect(parts.flat().sort((a, b) => a - b)).toEqual(items);
  expect(parts[1]).toEqual([1, 4, 7]);
  expect(shard(items, undefined)).toEqual(items);
  expect(shard(items, "")).toEqual(items);
  expect(() => shard(items, "3/3")).toThrow();
});
