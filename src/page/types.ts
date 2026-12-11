// The page shape every reading path returns. Engine results are converted to
// it at the engine adapters, so fusion, rendering and callers never depend on
// one engine's own types.

import type { Rect } from "../fusion/geometry.ts";

/** A run of text, or inline LaTeX without its `$` delimiters. */
export type Segment = { kind: "text" | "math"; text: string; box: Rect };

/** One printed line. Several segments when text and inline math alternate. */
export type Line = { segments: Segment[] };

/**
 * What a text block is on the page. Two roles stay out of the markdown:
 * `furniture` (headers, footers, page numbers) and `unread-formula` (a display
 * formula no math reader could read, kept as its raw line text).
 */
export type TextRole = "paragraph" | "caption" | "footnote" | "list" | "contents" | "reference" | "furniture" | "unread-formula" | "other";

export type HeadingBlock = { kind: "heading"; box: Rect; level: 1 | 2 | 3 | 4 | 5 | 6; lines: Line[] };
export type TextBlock = { kind: "text"; box: Rect; role: TextRole; lines: Line[] };
export type TableBlock = { kind: "table"; box: Rect; html: string };
export type FormulaBlock = { kind: "formula"; box: Rect; latex: string };
export type CodeBlock = { kind: "code"; box: Rect; code: string };
/**
 * A picture, chart or screenshot. Its text is kept here, and goes into the
 * markdown only when `textIsContent` is set: the figure covers most of the
 * page, as a scanned slide does.
 */
export type FigureBlock = { kind: "figure"; box: Rect; lines: Line[]; textIsContent: boolean };

export type Block = HeadingBlock | TextBlock | TableBlock | FormulaBlock | CodeBlock | FigureBlock;

/**
 * How the page was read:
 * - `fusion`: Paddle layout and lines, each line checked against Indra.
 * - `fusion-upscaled`: the same, on the page drawn at twice its size, because the print is too small for Paddle's layout.
 * - `indra-upscaled`: print too small for the layout pipeline, read by Indra alone at twice the size (quick mode, PDF pages Paddle has read, and scripts Paddle's recognizer cannot read).
 * - `indra`: Indra's reading alone: quick mode, a page Indra reads as well as the fusion would, or a page in a script Paddle's recognizer cannot read.
 * - `text-layer`: a PDF's own text.
 */
export type PageSource = "fusion" | "fusion-upscaled" | "indra-upscaled" | "indra" | "text-layer";

export type Page = {
  /** Blocks in reading order. */
  blocks: Block[];
  /** The page as Markdown: tables as HTML, math as LaTeX between `$`. */
  markdown: string;
  source: PageSource;
  /** Degrees counter-clockwise that turn the page upright: 90 for a page turned a quarter clockwise. */
  rotation: number;
  /**
   * Page size in pixels, which every box refers to: the page as read, after a
   * tilt was straightened (then larger than the input image). In document
   * mode a page given lying a quarter turn is read upright, so its width and
   * height are those of the upright page.
   * ponytail: in quick mode such a page reports the size as given while its
   * boxes are on the upright page Indra read; turning the canvas there too,
   * as readPage does in document mode, would clear it.
   */
  width: number;
  height: number;
  /** Milliseconds per stage, and `total`. */
  timings: Record<string, number>;
};

/** One printed line of a text reading: its text, its box and how sure the reader was. */
export type TextLine = {
  /** The line as read; inline math stays between `$` signs. */
  text: string;
  /** In pixels of the image as given (for a PDF, of the page rendered at 200 dpi). */
  box: Rect;
  /** The recognizer's confidence, 0 to 1. */
  confidence: number;
};

/**
 * One page read as text lines, with no layout, tables or Markdown: what
 * `recognize()` and `ocr()` return.
 */
export type TextPage = {
  /** The lines in reading order. */
  lines: TextLine[];
  /** The lines' text, one per row. */
  text: string;
  /** Mean confidence of the lines, 0 when the page has none. */
  confidence: number;
  /** Degrees counter-clockwise that turn the page upright: 90 for a page turned a quarter clockwise. The boxes are on the page as given. */
  rotation: number;
  /** Size of the image as given, which every box refers to. */
  width: number;
  height: number;
  /** Milliseconds per stage, and `total`. */
  timings: Record<string, number>;
};
