// Marks single-letter math variables in running text as inline math.
//
// Printed mathematics sets variables such as k, n or f(x) in italics inside
// prose. Line recognizers read them as plain letters, so a page with formulas
// comes out with stray one-letter words. A page counts as mathematical only
// when the layout already found formulas on it, so ordinary prose is not
// touched.
import type { Segment } from "../page/types.ts";

/** Formulas the layout must find on a page before its variables are marked. */
export const MATH_PAGE_MIN_FORMULAS = 2;

// A lone lowercase letter other than the article "a", or a one-letter function
// applied to letters and digits, such as f(x) or g(n, k). Trailing punctuation
// stays outside the math.
const VARIABLE = /^([b-z]|[a-zA-Z]\([a-z0-9, ]{1,8}\))([.,;:]?)$/;

/** Splits a text segment so each variable becomes its own math segment. */
export function splitMathVariables(segment: Segment): Segment[] {
  if (segment.kind !== "text") return [segment];
  const out: Segment[] = [];
  let text: string[] = [];
  const flush = () => {
    if (text.length) out.push({ kind: "text", text: text.join(" "), box: segment.box });
    text = [];
  };
  for (const token of segment.text.split(" ")) {
    const m = VARIABLE.exec(token);
    if (!m) {
      text.push(token);
      continue;
    }
    flush();
    out.push({ kind: "math", text: m[1], box: segment.box });
    if (m[2]) text.push(m[2]);
  }
  flush();
  return out;
}

/**
 * Formulas a page must hold before the rules below apply. On such a page a
 * stray capital, a pair in parentheses or a letter joined to a word is nearly
 * always math, and the references mark it so: single letters and digits are
 * 535 of the 861 extra tokens on 37 OmniDocBench exam pages (bench/RESULTS.md,
 * "Math tokens on formula pages").
 */
export const DENSE_MATH_MIN_FORMULAS = 8;

const DENSE_MATH = new RegExp(
  [
    // a lone capital other than A and I: a point, a set, a matrix; not an initial ("J.") or a label ("B-4")
    String.raw`(?<![\p{L}\p{N}$'’.-])[B-HJ-Z](?![\p{L}\p{N}'’.-])`,
    // a variable joined to a word: y-coordinate, n-gon, x-axis
    String.raw`(?<![\p{L}\p{N}$])[a-zA-Z](?=-\p{Ll}{3,})`,
    // short terms in parentheses: (0,0), (a, 0), (x, y, z)
    String.raw`\(\s*[a-zA-Z0-9]{1,2}(?:\s*,\s*[a-zA-Z0-9]{1,2})+\s*\)`,
    // a subscript written out: y_0, a_n
    String.raw`(?<![\p{L}\p{N}$])[a-zA-Z]_\{?[a-zA-Z0-9]{1,3}\}?`,
  ].join("|"),
  "gu",
);

/** On a page dense with formulas: each match of DENSE_MATH in a text segment becomes its own math segment. */
export function splitDenseMath(segment: Segment): Segment[] {
  if (segment.kind !== "text") return [segment];
  const out: Segment[] = [];
  let last = 0;
  const text = (from: number, to?: number) => {
    const t = segment.text.slice(from, to).trim();
    if (t) out.push({ kind: "text", text: t, box: segment.box });
  };
  for (const m of segment.text.matchAll(DENSE_MATH)) {
    text(last, m.index);
    out.push({ kind: "math", text: m[0], box: segment.box });
    last = m.index + m[0].length;
  }
  if (last === 0) return [segment];
  text(last);
  return out;
}

/** "> 1" or "= n" at the start of the text after a formula. */
const COMPARED_AFTER = /^\s*([<>=≤≥])\s*(\d+(?:\.\d+)?|[a-zA-Z])(?![\p{L}\p{N}])/u;
/** "0 <" or "n =" at the end of the text before a formula. */
const COMPARED_BEFORE = /(?<![\p{L}\p{N}$])(\d+(?:\.\d+)?|[b-zB-HJ-Z])\s*([<>=≤≥])\s*$/u;

/**
 * On a page dense with formulas: a number or a letter compared with the
 * formula beside it joins that formula, as in "$x$ > 1" and "0 < $y$".
 */
export function joinComparisons(segments: readonly Segment[]): Segment[] {
  const out = segments.map((s) => ({ ...s }));
  out.forEach((formula, i) => {
    if (formula.kind !== "math") return;
    const next = out[i + 1], prev = out[i - 1];
    const after = next?.kind === "text" ? COMPARED_AFTER.exec(next.text) : null;
    if (next && after) {
      formula.text += ` ${after[1]} ${after[2]}`;
      next.text = next.text.slice(after[0].length).trimStart();
    }
    const before = prev?.kind === "text" ? COMPARED_BEFORE.exec(prev.text) : null;
    if (prev && before) {
      formula.text = `${before[1]} ${before[2]} ${formula.text}`;
      prev.text = prev.text.slice(0, before.index).trimEnd();
    }
  });
  return out.filter((s) => s.kind === "math" || s.text !== "");
}
