import { describe, expect, test } from "bun:test";
import type { Segment } from "../page/types.ts";
import { joinComparisons, splitDenseMath, splitMathVariables } from "./math-variables.ts";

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

describe("splitDenseMath", () => {
  test("marks lone capitals, joined variables, tuples and subscripts", () => {
    expect(kinds(splitDenseMath(text("the area of R between (0,0) and P has maximal y-coordinate at least y_0")))).toEqual([
      "text:the area of",
      "math:R",
      "text:between",
      "math:(0,0)",
      "text:and",
      "math:P",
      "text:has maximal",
      "math:y",
      "text:-coordinate at least",
      "math:y_0",
    ]);
  });
  test("leaves A, I, initials, labels and words alone", () => {
    const s = text("A proof by J. Smith. I use B-4 and Lemma C1 here");
    expect(splitDenseMath(s)).toEqual([s]);
  });
});

describe("joinComparisons", () => {
  const math = (t: string): Segment => ({ kind: "math", text: t, box });
  test("joins a compared number or letter to the formula beside it", () => {
    expect(kinds(joinComparisons([text("negative for"), math("x"), text("> 1. An equivalent statement")]))).toEqual(["text:negative for", "math:x > 1", "text:. An equivalent statement"]);
    expect(kinds(joinComparisons([text("for 0 <"), math("y"), text("< 1, we conclude")]))).toEqual(["text:for", "math:0 < y < 1", "text:, we conclude"]);
  });
  test("leaves prose beside a formula alone", () => {
    expect(kinds(joinComparisons([text("so"), math("n"), text("is even")]))).toEqual(["text:so", "math:n", "text:is even"]);
  });
});
