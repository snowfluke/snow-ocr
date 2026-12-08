// Splits a recognizer's line text into text and inline-math segments.
// Indra writes inline math as `$...$` inside its line text; Paddle gives math
// as separate items. Both end up as segments, so the renderer escapes text and
// passes math through in one place.

import type { Rect } from "../fusion/geometry.ts";
import type { Segment } from "./types.ts";

// `$...$`, except two prices: a span that starts with a digit and whose
// closing sign is followed by a digit, as in "$5 to $10", is currency.
const INLINE_MATH = /\$(?!\d[^$]*\$\d)([^$]+)\$/g;

export function splitInlineMath(text: string, box: Rect): Segment[] {
  const out: Segment[] = [];
  let at = 0;
  for (const m of text.matchAll(INLINE_MATH)) {
    const before = text.slice(at, m.index).trim();
    if (before) out.push({ kind: "text", text: before, box });
    out.push({ kind: "math", text: m[1].trim(), box });
    at = m.index + m[0].length;
  }
  const rest = text.slice(at).trim();
  if (rest) out.push({ kind: "text", text: rest, box });
  return out;
}
