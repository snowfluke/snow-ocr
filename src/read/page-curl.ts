// Decides whether a page is a photo to flatten with ArbDR before it is read.
//
// Two of ArbDR's own measures (src/engines/arbdr.ts), and the page's shape:
// - Bend: after ArbDR's first stage has normalized the page's scale and
//   rotation, its second stage predicts the page's bend as a control grid; a
//   flat page's grid is a straight lattice (median 0.7 degrees on flat pages,
//   3.9 on DocUNet photos).
// - Coverage: the share of the image the page covers; a photo shows the
//   background around the page.
// - Shape: ArbDR's input is portrait (488 x 712). A landscape slide is
//   squeezed about two times sideways, and its graphics measured as bend:
//   all 4 flat pages of the 175 held-out pages that passed the other two tests
//   were landscape slides. A landscape photo is then not flattened (4 of 130
//   DocUNet photos).
// The page reader also leaves a page Indra found turned a quarter to Paddle's
// orientation classifier: flattening such pages lost 10.8 points.
//
// Measured with each set read as given and after ArbDR (bench/RESULTS.md, "ArbDR"):
// flattened none of the 86 Benchmars pages and none of the 175 held-out pages,
// and 108 of 130 DocUNet photos (0.5395 to 0.8390 word F1 against the scans).
// Flattening every page cost the 86 Benchmars pages 1.2 points.
//
// Paddle's own unwarping (UVDoc) is not used: on the DocUNet photos snow-ocr
// read ArbDR's pages at 0.8603 against 0.7794 for UVDoc on every page, and
// UVDoc's grid counted a tilted page as bent.
import type { Bend } from "../engines/arbdr.ts";

/** ArbDR bend, in degrees, above which a page counts as bent. */
export const FLATTEN_MIN_BEND = 2;
/** Page coverage below which the image shows background around the page. */
export const FLATTEN_MAX_COVERAGE = 0.9;

/** True for a portrait image: the only shape whose bend is measured (see the file comment). */
export function canMeasureBend(page: { width: number; height: number }): boolean {
  return page.width <= page.height;
}

/** True when a measured page is a bent photo, to be flattened before it is read. */
export function shouldFlatten(bend: Pick<Bend, "degrees" | "coverage">): boolean {
  return bend.degrees > FLATTEN_MIN_BEND && bend.coverage < FLATTEN_MAX_COVERAGE;
}
