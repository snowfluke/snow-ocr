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
