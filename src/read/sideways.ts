// Print set sideways on a page that Indra reads as upright: a wide table
// turned a quarter, with an upright page number beside it. Indra's
// orientation model goes by the upright furniture, its detector finds no
// lines in the sideways print, and the page comes back nearly empty: the
// DocParsingBench page academic_paper_00019 gave 2 lines, and 40 once turned
// (bench/RESULTS.md, "Sideways print").
import type { Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";
import { uprightQuarter } from "../engines/indra.ts";

export const SIDEWAYS = {
  /** Only a page with this few lines is checked: a page of upright text is not sideways, and the check costs a detector pass. */
  maxUprightLines: 10,
  /** A text line is at least this many times as wide as it is tall. A sideways line seen upright is a short stub or nothing. */
  wideRatio: 4,
  /** The turned page must show this many wide lines, and this many times the upright page's. Of 1,106 benchmark pages only the sideways one passes. */
  minWideLines: 6,
  minGain: 2,
} as const;

/** The turn turnedIfSideways makes, as Indra counts (uprightQuarter): the page as given is taken to lie a quarter turn counter-clockwise. */
export const QUARTER = 90;

/** A box as x0, y0, x1, y1. */
type LineBox = readonly number[];

const wideLines = (boxes: readonly LineBox[]) => boxes.filter((b) => b[2]! - b[0]! >= SIDEWAYS.wideRatio * (b[3]! - b[1]!)).length;

/** True when the turned page shows text lines and the upright page does not. */
export function printRunsSideways(upright: readonly LineBox[], turned: readonly LineBox[]): boolean {
  if (upright.length > SIDEWAYS.maxUprightLines) return false;
  const wide = wideLines(turned);
  return wide >= SIDEWAYS.minWideLines && wide >= SIDEWAYS.minGain * Math.max(1, wideLines(upright));
}

/**
 * `canvas` turned a quarter when its print runs sideways, else null. Which
 * way does not matter: Indra reads a page given upside down by itself.
 * (ponytail: the whole page is turned, so upright lines beside the sideways
 * print are lost; reading the two regions apart would keep them.)
 */
export async function turnedIfSideways(indra: IndraOcrService, canvas: Canvas, page: IndraPage): Promise<Canvas | null> {
  if (page.rotation !== 0 || page.vertical || page.lines.length > SIDEWAYS.maxUprightLines) return null;
  const turned = uprightQuarter(canvas, QUARTER);
  return printRunsSideways(page.lines.map((l) => l.box), await indra.detect(turned as never)) ? turned : null;
}
