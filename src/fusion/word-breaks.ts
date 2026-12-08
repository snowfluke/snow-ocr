// Corrects Paddle's word breaks with Indra's reading of the same line.
//
// Paddle reads characters well but merges or splits words ("w ebapp",
// "byjan242016"); Indra keeps word spacing. Indra may only move the breaks:
// when its letters and digits differ from Paddle's, there is no third reader
// to say which engine is right, so Paddle's reading stays. A reading with a
// `$` holds Indra's inline math, which the inline-math rule handles; copied
// into plain text, one unpaired `$` turns the prose that follows into math.

const NOT_ALNUM = /[^\p{L}\p{N}]+/gu;
const SPACES = /\s+/g;

/** Letters and digits only. */
function characterKey(text: string): string {
  return text.replace(NOT_ALNUM, "");
}

/** The same characters, plus where the word breaks fall. */
function spacingKey(text: string): string {
  return text
    .split(SPACES)
    .map(characterKey)
    .filter((w) => w !== "")
    .join(" ");
}

/**
 * Shortest shared run of letters and digits that may move word breaks: a
 * shorter one ("a", "b 3") matches by chance inside a longer line.
 * ponytail: fixed length, not tested against other values.
 */
const MIN_SHARED_CHARACTERS = 6;

const ALNUM = /[\p{L}\p{N}]/u;
const SPACE = /\s/;
/** A capital letter or a digit: where a word starts in a line with no space before it. */
const STARTS_WORD = /[\p{Lu}\p{N}]/u;

/**
 * Indra's word breaks for `primary`. With the same characters, `other` itself
 * (when its breaks differ). When one reading's characters occur exactly once
 * inside the other's, as when Indra reads "Bob likes _ His mother likes" as one
 * line and Paddle reads "Boblikes", Indra's breaks move into the shared part
 * and Paddle keeps its characters and punctuation. Never from a reading with a `$`.
 */
export function fixWordBreaks(primary: string, other: string): string {
  if (other.includes("$")) return primary;
  if (characterKey(primary) === characterKey(other)) return spacingKey(primary) === spacingKey(other) ? primary : other;
  return sharedBreaks(primary, other);
}

/** Alnum indices where a word of `text` starts, after the first. */
function wordStarts(text: string): Set<number> {
  const starts = new Set<number>();
  let index = 0;
  let inWord = false;
  for (const ch of text) {
    if (ALNUM.test(ch)) {
      if (!inWord && index > 0) starts.add(index);
      inWord = true;
      index++;
    } else if (SPACE.test(ch)) inWord = false;
  }
  return starts;
}

/** The one place `part` occurs in `whole`, or -1 when it occurs never or more than once. */
function onlyIndex(whole: string, part: string): number {
  const at = whole.indexOf(part);
  return at >= 0 && whole.indexOf(part, at + 1) < 0 ? at : -1;
}

function sharedBreaks(primary: string, other: string): string {
  const pk = characterKey(primary).toLowerCase();
  const ok = characterKey(other).toLowerCase();
  if (Math.min(pk.length, ok.length) < MIN_SHARED_CHARACTERS) return primary;
  // The shared run, as [start, end) in primary's alnum indices, and where it starts in other's.
  let start: number, end: number, otherStart: number;
  const inPrimary = onlyIndex(pk, ok);
  if (inPrimary >= 0) [start, end, otherStart] = [inPrimary, inPrimary + ok.length, 0];
  else {
    const inOther = onlyIndex(ok, pk);
    if (inOther < 0) return primary;
    [start, end, otherStart] = [0, pk.length, inOther];
  }
  const otherBreaks = wordStarts(other);
  const primaryAlnum = [...primary].filter((ch) => ALNUM.test(ch));
  // At an edge of the shared run, Indra's line may start or end a word, or may
  // have lost a letter ("Let's rea" for "Let's read."). A break goes in only
  // where the next word starts with a capital or a digit, as in "B Let's play".
  const startsWord = (i: number) => STARTS_WORD.test(primaryAlnum[i] ?? "");
  const breakBefore = (i: number) =>
    (i > start && i < end && otherBreaks.has(otherStart + i - start)) || ((i === start || i === end) && i > 0 && i < pk.length && startsWord(i));
  let out = "";
  let index = 0; // alnum characters of primary written so far
  for (const ch of primary) {
    if (SPACE.test(ch)) {
      // Primary's own spaces stay outside the shared run; inside it Indra decides.
      if (index <= start || index >= end) out += ch;
      continue;
    }
    if (ALNUM.test(ch)) {
      if (breakBefore(index) && out !== "" && !SPACE.test(out.at(-1)!)) {
        // The space goes before punctuation that opens the word, as in "B (let".
        let cut = out.length;
        while (cut > 0 && !ALNUM.test(out[cut - 1]!) && !SPACE.test(out[cut - 1]!)) cut--;
        out = cut === 0 || SPACE.test(out[cut - 1]!) ? out : `${out.slice(0, cut)} ${out.slice(cut)}`;
      }
      index++;
    }
    out += ch;
  }
  return out;
}
