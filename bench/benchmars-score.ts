// Replica of the Benchmars OCR word-F1 scorer. The site publishes no scorer
// code, so these rules were fitted to its per-page numbers: on 933 published
// (engine, page) scores the replica is within 0.005 on all but one (Indra on
// the 2009 Putnam solutions page 3: 0.928 against 0.420, cause unknown), with
// a mean absolute error of 0.00007.
//
// Order matters and matches the site: math is removed first, then anything
// from a `<` to the next `>` counts as a tag, even across lines. So a `<` in
// prose ("x < 1") removes the text up to the next `>`, and one unpaired `$`
// turns the prose up to the next `$` into math.

export type PageScore = { f1: number; recall: number; precision: number };
export type BenchItem = {
  id: string;
  input: { src: string };
  tags: { source: string; layout: string };
  reference: string;
  reference_extra?: string;
  outputs: Record<string, { text: string; ms: number; metrics: null | { word_f1: number | null } }>;
};

const IMAGE_LINK = /!\[[^\]]*\]\([^)]*\)/g;
const MATH = /\$\$[\s\S]*?\$\$|\\\[[\s\S]*?\\\]|\\\([\s\S]*?\\\)|\$[^$]*?\$/g;
const HTML_TAG = /<[^>]*>/g;
const WORD = /[\p{L}\p{N}]+/gu;

export function words(text: string): string[] {
  const plain = text.replace(IMAGE_LINK, " ").replace(MATH, " ").replace(HTML_TAG, " ");
  return Array.from(plain.matchAll(WORD), (m) => m[0].toLowerCase());
}

function bag(list: string[]): Map<string, number> {
  const m = new Map<string, number>();
  for (const w of list) m.set(w, (m.get(w) ?? 0) + 1);
  return m;
}

function overlap(a: Map<string, number>, b: Map<string, number>): number {
  let n = 0;
  for (const [w, c] of a) n += Math.min(c, b.get(w) ?? 0);
  return n;
}

/** Recall against the main content, precision against everything printed. Null when the reference has no words. */
export function scorePage(output: string, reference: string, referenceExtra = ""): PageScore | null {
  const ref = words(reference);
  if (ref.length === 0) return null;
  const out = bag(words(output));
  const all = bag([...ref, ...words(referenceExtra)]);
  const outCount = [...out.values()].reduce((a, b) => a + b, 0);
  const recall = overlap(out, bag(ref)) / ref.length;
  const precision = outCount ? overlap(out, all) / outCount : 0;
  const f1 = recall + precision ? (2 * recall * precision) / (recall + precision) : 0;
  return { f1, recall, precision };
}
