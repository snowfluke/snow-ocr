import { describe, expect, test } from "bun:test";
import type { Segment } from "./types.ts";
import { fixNumberZeros, repairMarkdownText, repairSegment } from "./text-repairs.ts";

const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
const text = (t: string): Segment => ({ kind: "text", text: t, box });
const kinds = (s: Segment[]) => s.map((x) => `${x.kind}:${x.text}`);

describe("fixNumberZeros", () => {
  test("writes a letter o inside a number as 0", () => {
    expect(fixNumberZeros("over £100,o0o, 70,00o displaced, 6o days, up o.5 per cent.")).toBe(
      "over £100,000, 70,000 displaced, 60 days, up 0.5 per cent.",
    );
  });
  test("leaves words, lone letters and numbers inside words alone", () => {
    expect(fixNumberZeros("Oh no, 1980s, o, CO2, 10okm, abc10o and 2024.")).toBe("Oh no, 1980s, o, CO2, 10okm, abc10o and 2024.");
  });
});

describe("repairSegment", () => {
  test("turns LaTeX commands into math segments", () => {
    expect(kinds(repairSegment(text("A zero-order \\lambda/2-plate for n\\leq k")))).toEqual([
      "text:A zero-order",
      "math:\\lambda",
      "text:/2-plate for n",
      "math:\\leq",
      "text:k",
    ]);
  });
  test("passes math segments through", () => {
    const m: Segment = { kind: "math", text: "10o", box };
    expect(repairSegment(m)).toEqual([m]);
  });
});

describe("repairMarkdownText", () => {
  test("repairs zeros and wraps commands in $", () => {
    expect(repairMarkdownText("B-1 For a given \\pi, 2o cases")).toBe("B-1 For a given $\\pi$, 20 cases");
  });
});
