// The messages between the playground page and its worker. Both sides import
// this file, so a protocol change is one edit that the type checker follows.

export type ReadMode = "document" | "quick";
export type FileKind = "image" | "pdf";

/** One block snow-ocr found, in the pixels of the page it read. */
import type { Page } from "../src/page/types.ts";

export type BlockView = {
  kind: "heading" | "text" | "table" | "formula" | "code" | "figure";
  box: { x0: number; y0: number; x1: number; y1: number };
  /** The block's text, to match it with its part of the Markdown. */
  text: string;
  /** True for a page header, footer or number, or other text the Markdown leaves out. */
  leftOut: boolean;
  /** True for a formula: a formula block, or a text block that is all math, as quick mode gives a display formula. */
  math: boolean;
};

export type PageView = {
  index: number;
  /** The page as snow-ocr's library returns it, for the JSON tab. */
  page: Page;
  markdown: string;
  blocks: BlockView[];
  /** Size of the page the boxes refer to. */
  width: number;
  height: number;
  /**
   * True when the boxes fit the image the page pane shows: snow-ocr did not
   * turn, straighten or flatten the page before reading it.
   */
  boxesFitImage: boolean;
  /** The rendered page, for a PDF; an image is shown from its own file. */
  image: ImageBitmap | null;
  seconds: number;
};

export type ToWorker =
  /** Download and open a mode's models without reading a file. */
  | { type: "prepare"; mode: ReadMode }
  | { type: "downloads"; action: "pause" | "resume" | "cancel" }
  | { type: "read"; id: number; mode: ReadMode; kind: FileKind; bytes: ArrayBuffer }
  /** Drop read `id` if it still waits for its models; a read already running finishes. */
  | { type: "cancel-read"; id: number };

export type FromWorker =
  /** Bytes of one model file, for the mode whose models are being prepared. */
  | { type: "download"; mode: ReadMode; url: string; loaded: number; total: number | null; fromCache: boolean }
  | { type: "prepared"; mode: ReadMode }
  | { type: "prepare-failed"; mode: ReadMode; cancelled: boolean; message: string }
  | { type: "loading"; id: number }
  | { type: "reading"; id: number; page: number; pages: number }
  | ({ type: "page"; id: number } & PageView)
  | { type: "done"; id: number; seconds: number }
  | { type: "failed"; id: number; message: string };
