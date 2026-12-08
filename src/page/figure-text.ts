// Decides whether the text inside a figure is part of the page's content.
//
// Chart ticks, screenshot menus and diagram labels are not body text, so a
// figure's text stays out of the markdown. The exception is a figure that
// covers most of the page, such as a slide or a scan stored as one picture:
// there the text is the content. Measured on the Benchmars pages, this rule
// beat keeping prose-like figure text (bench/RESULTS.md).

/** Share of the page a figure must cover before its text counts as content. */
export const CONTENT_FIGURE_MIN_AREA = 0.4;

export function figureTextIsContent(box: { x0: number; y0: number; x1: number; y1: number }, pageWidth: number, pageHeight: number): boolean {
  const area = ((box.x1 - box.x0) * (box.y1 - box.y0)) / (pageWidth * pageHeight);
  return area >= CONTENT_FIGURE_MIN_AREA;
}
