// When the page reader flattens a photo, before any engine reads it: with
// ArbDR in its fast mode, through ppu-paddle-ocr's unwarping (#183).
//
// ArbDR's own measure decides: after its first stage has normalized the
// page's scale and rotation, its second stage predicts the page's bend as a
// control grid, and a flat page's grid is a straight lattice. A page is
// flattened when the bend is above FLATTENING.flatLimitDegrees; landscape
// pages are left alone, because ArbDR's input is portrait (488 x 712) and a
// squeezed landscape slide measured as bent. A page Indra found turned a
// quarter is measured upright: on the 126 portrait DocUNet photos turned a
// quarter, as phone photos taken sideways, that read 0.8358 against 0.4542.
// Flattening such pages as given, sideways, had lost 10.8 points.
//
// Measured with each set read as given and after ArbDR (bench/RESULTS.md,
// "ArbDR"): flat pages a median bend of 0.7 degrees, DocUNet photos 3.9.
// The rule flattened none of the 86 Benchmars pages and none of the 175
// held-out pages, and took the 130 DocUNet photos from 0.5395 to 0.8373 word
// F1 against the scans' reading. Flattening every page cost the 86 Benchmars
// pages 1.2 points. UVDoc on every photo gave 0.7794, and its grid counted a
// tilted page as bent.
import type { Canvas } from "@napi-rs/canvas";
import type { UnwarpMapping, UnwarpResult } from "ppu-paddle-ocr";
import { uprightQuarter } from "../engines/indra.ts";
import type { Flattening } from "../engines/paddle.ts";

/** The flatten rule as ppu-paddle-ocr's unwarping options. */
export const FLATTENING: Flattening = { method: "arbdr", flatLimitDegrees: 2, skipLandscape: true };

/** ppu-paddle-ocr's unwarping stage with FLATTENING, open for as long as the engines are. */
export type Flattener = {
  unwarp(page: Canvas): Promise<UnwarpResult>;
  close(): Promise<void>;
};

/** A page ArbDR flattened. `mapping` takes a box on `canvas` back to the page ArbDR was given: the input, turned upright by `quarter` when Indra found it turned a quarter. */
export type Flattened = { canvas: Canvas; mapping: UnwarpMapping; quarter: 90 | 270 | null };

/**
 * `input` flattened when ArbDR measures it bent, measured upright when
 * Indra's `rotation` is a quarter turn; null when the page is flat or upside
 * down (no test set has an upside-down photo).
 */
export async function flattenIfBent(flattener: Flattener, input: Canvas, rotation: number): Promise<Flattened | null> {
  const quarter = rotation === 90 || rotation === 270 ? rotation : null;
  if (rotation !== 0 && !quarter) return null;
  const r = await flattener.unwarp(quarter ? uprightQuarter(input, quarter) : input);
  return r.status === "unwarped" ? { canvas: r.canvas as unknown as Canvas, mapping: r.mapping, quarter } : null;
}
