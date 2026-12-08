// Page geometry shared by the fusion stages. Every engine adapter converts its
// boxes to this shape, in pixels of the image as given.

export type Rect = { x0: number; y0: number; x1: number; y1: number };

/** Overlap of two intervals divided by their union; 0 when they do not touch. */
export function intervalIou(a0: number, a1: number, b0: number, b1: number): number {
  const inter = Math.min(a1, b1) - Math.max(a0, b0);
  if (inter <= 0) return 0;
  return inter / (Math.max(a1, b1) - Math.min(a0, b0));
}

/** The smallest box that holds every box in `rects`, which must not be empty. */
export function boundingRect(rects: readonly Rect[]): Rect {
  return {
    x0: Math.min(...rects.map((r) => r.x0)),
    y0: Math.min(...rects.map((r) => r.y0)),
    x1: Math.max(...rects.map((r) => r.x1)),
    y1: Math.max(...rects.map((r) => r.y1)),
  };
}

/** Two boxes read the same line when they overlap this much on both axes. */
const SAME_LINE_X = 0.7;
const SAME_LINE_Y = 0.5;

export function sameLine(a: Rect, b: Rect): boolean {
  return intervalIou(a.x0, a.x1, b.x0, b.x1) >= SAME_LINE_X && intervalIou(a.y0, a.y1, b.y0, b.y1) >= SAME_LINE_Y;
}
