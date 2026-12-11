// Dense print. Indra's detector reads every page at a long side of 1,024 px
// (`det_long_side` in the model's meta.json) and runs again larger only when
// its median box there is under 9 px. On dense print neighbouring lines merge
// into boxes taller than that, so the larger pass never starts and whole lines
// go missing: the ParseBench `protest` scan had 36 of about 80 lines found,
// recall 0.23 (bench/RESULTS.md, "Dense print").
import type { Canvas } from "@napi-rs/canvas";
import type { IndraOcrService, Page as IndraPage } from "ppu-indra-ocr";

/** The detector's long side for a page whose lines merge at the model's own side. */
export const DENSE_LONG_SIDE = 1536;

/** A detector box in the detector's input pixels: x0, y0, x1, y1, score. */
type DetBox = readonly number[];

/** The part of ppu-indra-ocr's IndraPipeline used here. Its own type marks `longSide` read-only. */
type DetectorPipeline = { longSide: number; detectAt(gray: unknown, longSide: number): Promise<{ boxes: DetBox[] }> };

const pipelineOf = (indra: IndraOcrService) => indra.pipeline as unknown as DetectorPipeline;

/**
 * Lines merged at the smaller side when the larger side finds this many times
 * as many boxes. Measured on 461 ParseBench pages and the 86 Benchmars
 * previews (bench/RESULTS.md, "Dense print").
 */
export const MERGE_RULE = {
  minBoxRatio: 1.5,
  /**
   * The same lines at 1.5 times the side are about 1.5 times as tall. Outside
   * this range the larger side found other things: blobs that merged further
   * (`3rd`, 3.25) or a different set of lines.
   */
  heightRatio: [1.2, 1.8],
} as const;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length ? s[s.length >> 1]! : 0;
};
const heightOf = (b: DetBox) => b[3]! - b[1]!;

/** Share of boxes that cover more than 30% of a neighbour's height and width: lines the detector drew on top of each other. */
export function overlapShare(boxes: readonly DetBox[]): number {
  const covers = (a: DetBox, b: DetBox) =>
    Math.min(a[2]!, b[2]!) - Math.max(a[0]!, b[0]!) > 0.3 * Math.min(a[2]! - a[0]!, b[2]! - b[0]!) &&
    Math.min(a[3]!, b[3]!) - Math.max(a[1]!, b[1]!) > 0.3 * Math.min(heightOf(a), heightOf(b));
  const n = boxes.filter((a) => boxes.some((b) => b !== a && covers(a, b))).length;
  return boxes.length ? n / boxes.length : 0;
}

/** True when the larger pass split lines that the default pass merged. */
export function linesMerged(atDefault: readonly DetBox[], atDense: readonly DetBox[]): boolean {
  if (atDefault.length === 0) return false;
  const heightRatio = median(atDense.map(heightOf)) / Math.max(median(atDefault.map(heightOf)), 0.1);
  return (
    atDense.length / atDefault.length >= MERGE_RULE.minBoxRatio &&
    heightRatio >= MERGE_RULE.heightRatio[0] &&
    heightRatio <= MERGE_RULE.heightRatio[1] &&
    overlapShare(atDense) < overlapShare(atDefault)
  );
}

/**
 * The two detector passes run only on a page whose own lines overlap at least
 * this share. A merged line overlaps the lines it absorbed in part (`protest`
 * 0.31, `scanbook` 0.77); 0.02 skips about 70% of the ParseBench scans and
 * Benchmars previews, which kept the check's cost (390 ms median on a 1,565 ms
 * page) off them. It also skips the newspaper previews, where the larger side
 * lost points (WSJ 0.922 -> 0.902); one dense ParseBench newspaper,
 * `topofthenews`, still passes and reads the same at both sides.
 */
export const MIN_LINE_OVERLAP = 0.02;

/** Runs Indra's detector on `canvas` at its own side and at DENSE_LONG_SIDE, and compares the two. */
export async function hasMergedLines(indra: IndraOcrService, canvas: Canvas, page: IndraPage): Promise<boolean> {
  if (overlapShare(page.lines.map((l) => l.box)) < MIN_LINE_OVERLAP) return false;
  const pipeline = pipelineOf(indra);
  const gray = await indra.toGray(canvas as never);
  const atDefault = await pipeline.detectAt(gray, pipeline.longSide);
  const atDense = await pipeline.detectAt(gray, DENSE_LONG_SIDE);
  return linesMerged(atDefault.boxes, atDense.boxes);
}

/**
 * Runs `read` with Indra's detector at `longSide`, then restores the model's
 * side. (ponytail: sets a field of ppu-indra-ocr's pipeline, which is safe only
 * because one Indra service reads one page at a time: the worker and
 * SnowOcrService queue their jobs, and recognizePdfStream awaits each page. A
 * detector-side option in ppu-indra-ocr, or its larger pass starting on merged
 * lines, would replace it: PT-Perkasa-Pilar-Utama/ppu-indra-ocr#35.)
 */
export async function withDetectorSide<T>(indra: IndraOcrService, longSide: number, read: () => Promise<T>): Promise<T> {
  const pipeline = pipelineOf(indra);
  const own = pipeline.longSide;
  pipeline.longSide = longSide;
  try {
    return await read();
  } finally {
    pipeline.longSide = own;
  }
}
