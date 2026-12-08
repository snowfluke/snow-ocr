// Pairs a line of the primary engine with the one line of another engine that
// covers the same place on the page. Lines that two engines cut differently
// (one line against two) get no partner and keep the primary reading.
import { sameLine, type Rect } from "./geometry.ts";

/** A line of the second engine (Indra): where it is, what it read, and how sure its recognizer was (0 to 1). */
export type PlacedLine = { rect: Rect; text: string; conf: number };

/** The other engine's line for `target`, or null when there is not exactly one. */
export function partnerLine(target: Rect, lines: readonly PlacedLine[]): PlacedLine | null {
  let found: PlacedLine | null = null;
  for (const l of lines) {
    if (!sameLine(target, l.rect)) continue;
    if (found) return null;
    found = l;
  }
  return found;
}
