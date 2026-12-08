import { describe, expect, test } from "bun:test";
import type { Segment } from "../page/types.ts";
import { splitMathVariables } from "./math-variables.ts";

const box = { x0: 0, y0: 0, x1: 1, y1: 1 };
const text = (t: string): Segment => ({ kind: "text", text: t, box });
const kinds = (s: Segment[]) => s.map((x) => `${x.kind}:${x.text}`);

describe("splitMathVariables", () => {
  test("turns lone variables and one-letter functions into math segments", () => {
    expect(kinds(splitMathVariables(text("use induction on k. Let f(x) be")))).toEqual([
      "text:use induction on",
      "math:k",
      "text:. Let",
      "math:f(x)",
      "text:be",
    ]);
  });
  test("leaves the article a, capitals and longer words alone", () => {
    expect(kinds(splitMathVariables(text("a polynomial of degree A in Waring's x-ray")))).toEqual([
      "text:a polynomial of degree A in Waring's x-ray",
    ]);
  });
  test("passes math segments through", () => {
    const m: Segment = { kind: "math", text: "x^2", box };
    expect(splitMathVariables(m)).toEqual([m]);
  });
});
