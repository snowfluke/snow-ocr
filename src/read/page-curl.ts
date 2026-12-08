// When the page reader flattens a photo, before any engine reads it: with
// ArbDR in its fast mode, through ppu-paddle-ocr's unwarping (#183).
//
// ArbDR's own measure decides: after its first stage has normalized the
// page's scale and rotation, its second stage predicts the page's bend as a
// control grid, and a flat page's grid is a straight lattice. A page is
// flattened when the bend is above FLATTENING.flatLimitDegrees; landscape
// pages are left alone, because ArbDR's input is portrait (488 x 712) and a
// squeezed landscape slide measured as bent. The page reader also leaves a
// page Indra found turned a quarter to Paddle's orientation classifier:
// flattening such pages lost 10.8 points.
//
// Measured with each set read as given and after ArbDR (bench/RESULTS.md,
// "ArbDR"): flat pages a median bend of 0.7 degrees, DocUNet photos 3.9.
// The rule flattened none of the 86 Benchmars pages and none of the 175
// held-out pages, and took the 130 DocUNet photos from 0.5395 to 0.8373 word
// F1 against the scans' reading. Flattening every page cost the 86 Benchmars
// pages 1.2 points. UVDoc on every photo gave 0.7794, and its grid counted a
// tilted page as bent.
import type { Flattening } from "../engines/paddle.ts";

/** The flatten rule as ppu-paddle-ocr's unwarping options. */
export const FLATTENING: Flattening = { method: "arbdr", flatLimitDegrees: 2, skipLandscape: true };
