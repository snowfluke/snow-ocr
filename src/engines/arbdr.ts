// Adapter for ArbDR (Wang et al., "Cascaded Robust Rectification for Arbitrary
// Document Images", IEEE TMM 2026; https://github.com/chaoyunwang/ArbDR,
// Apache-2.0), which flattens photographed pages. This is a port of its CPU
// ONNX engine's fast mode (deploy/infer_onnx.py and deploy/geometry_np.py,
// one refinement step):
//
//   1. L-Net predicts where the page is; an affine map normalizes its scale,
//      rotation and framing into the 488 x 712 input (the canonical view).
//   2. C-Net predicts the page's bend in the canonical view.
//   3. F-Net predicts one correction on the page flattened so far.
//   4. The composed grid redraws the page once, at the photo's own size.
//
// After step 2 the bend is known, so a caller can stop there for a flat page
// (bendOf) and pay for steps 3 and 4 only on a bent one. On the 130 DocUNet
// photos, snow-ocr read ArbDR's pages at 0.8603 word F1 against 0.7794 for
// UVDoc on every page (bench/RESULTS.md, "ArbDR").
//
// The port samples straight from the page's RGBA bytes, so a large photo is
// never held as a float image.
import type { Canvas } from "@napi-rs/canvas";
import { createCanvas } from "@napi-rs/canvas";
import * as ort from "onnxruntime-node";
import { modelPath, type ModelFile } from "./model-files.ts";
import { openFixedShape, type EngineSession, type GpuProvider } from "./session.ts";

const REPO = "https://huggingface.co/Chao-Yun/ArbDR/resolve/7dea00e09849d6c7e91c9e525c9e79b8319d7fdc/onnx";
/** The three FP32 stages of ArbDR v1.0.0, pinned (about 32 MB each). */
export const ARBDR_FILES: Record<"lnet" | "cnet" | "fnet", ModelFile> = {
  lnet: { url: `${REPO}/arbdr_lnet.onnx`, sha256: "9f18453c365465f45572d9506d551d1c5bedc0ff33731e8d0693be59ac647e18" },
  cnet: { url: `${REPO}/arbdr_cnet.onnx`, sha256: "1554c78b77d255fa2e1f2906b295f92fc4d98667ea927240ca143730398721ec" },
  fnet: { url: `${REPO}/arbdr_fnet.onnx`, sha256: "dfcec19e898859628c2eaea59cc6b4d8854f5038ee599a78de869851c2103cdd" },
};

/** The models' fixed input, width by height, and their control grid, rows by columns. */
const W = 488, H = 712;
const GH = 45, GW = 31;
/** Share of the canonical view left around the page by the affine normalization (ArbDR's default). */
const MARGIN = 0.03;

export type Arbdr = { lnet: ort.InferenceSession; cnet: ort.InferenceSession; fnet: ort.InferenceSession };

/** Opens the three stages; their input size is fixed, so they go to the worker's GPU when it has one. */
export async function openArbdr(session: EngineSession, gpu: GpuProvider): Promise<Arbdr> {
  const [lnet, cnet, fnet] = await Promise.all([ARBDR_FILES.lnet, ARBDR_FILES.cnet, ARBDR_FILES.fnet].map(async (f) => openFixedShape(await modelPath(f), session, gpu)));
  return { lnet: lnet!, cnet: cnet!, fnet: fnet! };
}

export async function closeArbdr(a: Arbdr): Promise<void> {
  await Promise.all([a.lnet.release(), a.cnet.release(), a.fnet.release()]);
}

/** A page's pixels: RGBA bytes, as a canvas gives them. */
type Pixels = { rgba: Uint8ClampedArray; width: number; height: number };
/**
 * A control grid, GH rows by GW columns, x then y per node, in -1..1 of the
 * image it samples (align-corners convention: -1 and 1 are the outer pixel centres).
 */
type Grid = Float32Array;

/** Bilinear sample of RGB at pixel (x, y), 0..1; pixels outside the page count as black, as cv2.remap's constant border. */
function sample(p: Pixels, x: number, y: number, out: Float32Array, at: number): void {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
  out[at] = out[at + 1] = out[at + 2] = 0;
  for (let k = 0; k < 4; k++) {
    const xi = x0 + (k & 1), yi = y0 + (k >> 1);
    if (xi < 0 || yi < 0 || xi >= p.width || yi >= p.height) continue;
    const w = ((k & 1) ? fx : 1 - fx) * ((k >> 1) ? fy : 1 - fy);
    const i = (yi * p.width + xi) * 4;
    out[at] += (w * p.rgba[i]!) / 255;
    out[at + 1] += (w * p.rgba[i + 1]!) / 255;
    out[at + 2] += (w * p.rgba[i + 2]!) / 255;
  }
}

/** RGB planes for a model, from an interleaved W x H RGB image. */
function tensorOf(rgb: Float32Array): ort.Tensor {
  const plane = W * H, out = new Float32Array(3 * plane);
  for (let i = 0; i < plane; i++) for (let c = 0; c < 3; c++) out[c * plane + i] = rgb[i * 3 + c]!;
  return new ort.Tensor("float32", out, [1, 3, H, W]);
}

/** The page at the models' input size, as cv2.resize INTER_LINEAR does it (half-pixel centres). */
function resized(p: Pixels): Float32Array {
  const out = new Float32Array(W * H * 3);
  const sx = p.width / W, sy = p.height / H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(p.height - 1, Math.max(0, (y + 0.5) * sy - 0.5));
    for (let x = 0; x < W; x++) sample(p, Math.min(p.width - 1, Math.max(0, (x + 0.5) * sx - 0.5)), fy, out, (y * W + x) * 3);
  }
  return out;
}

/** Runs a stage; its output grid2d [1, 2, GH, GW] becomes x,y pairs per node. */
async function gridOf(model: ort.InferenceSession, input: ort.Tensor): Promise<Grid> {
  const out = (await model.run({ image: input })).grid2d;
  if (!out || out.dims.join() !== `1,2,${GH},${GW}`) throw new Error(`ArbDR returned grid2d [${out?.dims.join(", ")}], expected [1, 2, ${GH}, ${GW}]`);
  const data = out.data as Float32Array, n = GH * GW, grid = new Float32Array(2 * n);
  for (let i = 0; i < n; i++) {
    grid[2 * i] = data[i]!;
    grid[2 * i + 1] = data[n + i]!;
  }
  return grid;
}

/** Solves the 3 x 3 system M a = b (Gaussian elimination with partial pivoting). */
function solve3(m: number[][], b: number[]): number[] {
  const a = m.map((row, i) => [...row, b[i]!]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(a[r]![c]!) > Math.abs(a[p]![c]!)) p = r;
    [a[c], a[p]] = [a[p]!, a[c]!];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = a[r]![c]! / a[c]![c]!;
      for (let k = c; k < 4; k++) a[r]![k]! -= f * a[c]![k]!;
    }
  }
  return a.map((row, i) => row[3]! / row[i]!);
}

/**
 * ArbDR's affine normalization (rec_affine_from_grid_np): the affine map that
 * sends L-Net's page grid onto a straight lattice, scaled to fill the view
 * less the margin. Returns its inverse as [a, b, c, d, e, f]: x' = a x + b y + c, y' = d x + e y + f.
 */
function affineFromGrid(g: Grid): number[] {
  const n = GH * GW, eps = 1e-8;
  // Least squares over the nodes inside the frame (all nodes when fewer than 3 are).
  let inside = 0;
  for (let i = 0; i < n; i++) if (Math.abs(g[2 * i]!) <= 1 && Math.abs(g[2 * i + 1]!) <= 1) inside++;
  const xtx = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], xty = [[0, 0], [0, 0], [0, 0]];
  for (let j = 0, i = 0; j < GH; j++) {
    for (let k = 0; k < GW; k++, i++) {
      const x = g[2 * i]!, y = g[2 * i + 1]!;
      const w = inside < 3 || (Math.abs(x) <= 1 && Math.abs(y) <= 1) ? 1 : 0;
      const row = [x, y, 1], dst = [-1 + (2 * k) / (GW - 1), -1 + (2 * j) / (GH - 1)];
      for (let r = 0; r < 3; r++) {
        for (let c = 0; c < 3; c++) xtx[r]![c]! += w * row[r]! * row[c]!;
        xty[r]![0]! += w * row[r]! * dst[0]!;
        xty[r]![1]! += w * row[r]! * dst[1]!;
      }
    }
  }
  for (let r = 0; r < 3; r++) xtx[r]![r]! += eps;
  const ax = solve3(xtx, xty.map((r) => r[0]!)), ay = solve3(xtx, xty.map((r) => r[1]!));
  // Fit the projected nodes into [-1, 1] less the margin.
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = g[2 * i]!, y = g[2 * i + 1]!;
    const px = ax[0]! * x + ax[1]! * y + ax[2]!, py = ay[0]! * x + ay[1]! * y + ay[2]!;
    minX = Math.min(minX, px); maxX = Math.max(maxX, px); minY = Math.min(minY, py); maxY = Math.max(maxY, py);
  }
  const sx = (2 / (maxX - minX + eps)) * (1 - 2 * MARGIN), tx = -(2 / (maxX - minX + eps)) * minX - 1;
  const sy = (2 / (maxY - minY + eps)) * (1 - 2 * MARGIN), ty = -(2 / (maxY - minY + eps)) * minY - 1;
  // A = S * [ax; ay; 0 0 1], then invert the 2 x 3 affine part.
  const a = sx * ax[0]!, b = sx * ax[1]!, c = sx * ax[2]! + tx;
  const d = sy * ay[0]!, e = sy * ay[1]!, f = sy * ay[2]! + ty;
  const det = a * e - b * d;
  return [e / det, -b / det, (b * f - c * e) / det, -d / det, a / det, (c * d - a * f) / det];
}

/** The page drawn through the inverse affine map into the W x H canonical view. */
function affineView(p: Pixels, inv: number[]): Float32Array {
  const out = new Float32Array(W * H * 3);
  for (let y = 0; y < H; y++) {
    const gy = -1 + (2 * y) / (H - 1);
    for (let x = 0; x < W; x++) {
      const gx = -1 + (2 * x) / (W - 1);
      const sx = inv[0]! * gx + inv[1]! * gy + inv[2]!, sy = inv[3]! * gx + inv[4]! * gy + inv[5]!;
      sample(p, (sx + 1) * 0.5 * (p.width - 1), (sy + 1) * 0.5 * (p.height - 1), out, (y * W + x) * 3);
    }
  }
  return out;
}

/** A canonical-view grid mapped back to the photo through the inverse affine map. */
function toPhoto(g: Grid, inv: number[]): Grid {
  const out = new Float32Array(g.length);
  for (let i = 0; i < g.length; i += 2) {
    out[i] = inv[0]! * g[i]! + inv[1]! * g[i + 1]! + inv[2]!;
    out[i + 1] = inv[3]! * g[i]! + inv[4]! * g[i + 1]! + inv[5]!;
  }
  return out;
}

/** Index reflected into 0..size-1, as grid_sample's reflection padding with aligned corners. */
function reflect(i: number, size: number): number {
  const period = 2 * (size - 1), m = ((i % period) + period) % period;
  return m >= size ? period - m : m;
}

/** `local` applied after `cumulative` (compose_grids_np): each local node samples the cumulative grid. */
function compose(cumulative: Grid, local: Grid): Grid {
  const out = new Float32Array(cumulative.length);
  for (let i = 0; i < GH * GW; i++) {
    const px = (local[2 * i]! + 1) * 0.5 * (GW - 1), py = (local[2 * i + 1]! + 1) * 0.5 * (GH - 1);
    const x0 = Math.floor(px), y0 = Math.floor(py), wx = px - x0, wy = py - y0;
    const xs = [reflect(x0, GW), reflect(x0 + 1, GW)], ys = [reflect(y0, GH), reflect(y0 + 1, GH)];
    for (let c = 0; c < 2; c++) {
      out[2 * i + c] =
        cumulative[2 * (ys[0]! * GW + xs[0]!) + c]! * (1 - wx) * (1 - wy) + cumulative[2 * (ys[0]! * GW + xs[1]!) + c]! * wx * (1 - wy) +
        cumulative[2 * (ys[1]! * GW + xs[0]!) + c]! * (1 - wx) * wy + cumulative[2 * (ys[1]! * GW + xs[1]!) + c]! * wx * wy;
    }
  }
  return out;
}

/**
 * The page redrawn through `grid` at outW x outH (bilinear_unwarping_cv2):
 * the grid is upsampled with aligned corners, and each output pixel samples
 * the photo where its grid point lands. Calls `put` with each pixel's RGB.
 */
function remap(p: Pixels, grid: Grid, outW: number, outH: number, put: (i: number, rgb: Float32Array) => void): void {
  const col = new Float32Array(outW * 2), rgb = new Float32Array(3);
  const colIndex = new Int32Array(outW);
  for (let x = 0; x < outW; x++) {
    const gx = outW > 1 ? (x * (GW - 1)) / (outW - 1) : 0;
    colIndex[x] = Math.min(GW - 2, Math.floor(gx));
    col[2 * x] = gx - colIndex[x]!;
  }
  for (let y = 0; y < outH; y++) {
    const gy = outH > 1 ? (y * (GH - 1)) / (outH - 1) : 0;
    const j = Math.min(GH - 2, Math.floor(gy)), fy = gy - j;
    for (let x = 0; x < outW; x++) {
      const i = colIndex[x]!, fx = col[2 * x]!;
      const n00 = 2 * (j * GW + i), n01 = n00 + 2, n10 = n00 + 2 * GW, n11 = n10 + 2;
      const u = (grid[n00]! * (1 - fx) + grid[n01]! * fx) * (1 - fy) + (grid[n10]! * (1 - fx) + grid[n11]! * fx) * fy;
      const v = (grid[n00 + 1]! * (1 - fx) + grid[n01 + 1]! * fx) * (1 - fy) + (grid[n10 + 1]! * (1 - fx) + grid[n11 + 1]! * fx) * fy;
      sample(p, (u + 1) * 0.5 * (p.width - 1), (v + 1) * 0.5 * (p.height - 1), rgb, 0);
      put(y * outW + x, rgb);
    }
  }
}

/**
 * Root mean square turn, in degrees, of a canonical-view grid's rows and
 * columns away from level and plumb. A flat page's C-Net grid is a straight
 * lattice; tilt and scale are already removed by the affine normalization.
 */
export function gridBend(g: Grid): number {
  let sum = 0, segments = 0;
  const x = (i: number) => ((g[2 * i]! + 1) / 2) * (W - 1), y = (i: number) => ((g[2 * i + 1]! + 1) / 2) * (H - 1);
  for (let j = 0; j < GH; j++) {
    for (let k = 0; k < GW; k++) {
      const i = j * GW + k;
      if (k > 0) { sum += Math.atan2(y(i) - y(i - 1), x(i) - x(i - 1)) ** 2; segments++; }
      if (j > 0) { sum += Math.atan2(x(i) - x(i - GW), y(i) - y(i - GW)) ** 2; segments++; }
    }
  }
  return (Math.sqrt(sum / segments) * 180) / Math.PI;
}

/**
 * Share of the image the page covers: the area inside L-Net's page grid
 * outline over the image's area. A scan or a rendered page fills its image
 * (median 1.02 on flat pages); a photo shows the background around the page
 * (median 0.78 on DocUNet photos).
 */
export function pageCoverage(g: Grid): number {
  const outline: number[] = [];
  for (let k = 0; k < GW; k++) outline.push(k);
  for (let j = 1; j < GH; j++) outline.push(j * GW + GW - 1);
  for (let k = GW - 2; k >= 0; k--) outline.push((GH - 1) * GW + k);
  for (let j = GH - 2; j > 0; j--) outline.push(j * GW);
  let twice = 0;
  for (let n = 0; n < outline.length; n++) {
    const a = outline[n]!, b = outline[(n + 1) % outline.length]!;
    twice += g[2 * a]! * g[2 * b + 1]! - g[2 * a + 1]! * g[2 * b]!;
  }
  // The image spans -1..1 on both axes, an area of 4.
  return Math.abs(twice) / 2 / 4;
}

/** A page after ArbDR's first two stages: its bend and coverage, and the step that finishes flattening it. */
export type Bend = { degrees: number; coverage: number; flatten: () => Promise<Canvas> };

/** Runs stages 1 and 2 on the page and measures its bend. */
export async function bendOf(canvas: Canvas, a: Arbdr): Promise<Bend> {
  const { width, height } = canvas;
  const p: Pixels = { rgba: canvas.getContext("2d").getImageData(0, 0, width, height).data, width, height };
  const page = await gridOf(a.lnet, tensorOf(resized(p)));
  const inv = affineFromGrid(page);
  const g1 = await gridOf(a.cnet, tensorOf(affineView(p, inv)));
  return {
    degrees: gridBend(g1),
    coverage: pageCoverage(page),
    flatten: async () => {
      // Stage 3, one step: F-Net looks at the page flattened so far and corrects it.
      const coarse = toPhoto(g1, inv);
      const view = new Float32Array(W * H * 3);
      remap(p, coarse, W, H, (i, rgb) => view.set(rgb, i * 3));
      const grid = compose(coarse, await gridOf(a.fnet, tensorOf(view)));
      const out = createCanvas(width, height);
      const ctx = out.getContext("2d");
      const img = ctx.createImageData(width, height);
      // Truncated to bytes, as ArbDR's own output (astype uint8); a clamped array would round.
      remap(p, grid, width, height, (i, rgb) => {
        img.data[i * 4] = Math.floor(rgb[0]! * 255);
        img.data[i * 4 + 1] = Math.floor(rgb[1]! * 255);
        img.data[i * 4 + 2] = Math.floor(rgb[2]! * 255);
        img.data[i * 4 + 3] = 255;
      });
      ctx.putImageData(img, 0, 0);
      return out;
    },
  };
}
