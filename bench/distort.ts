// Makes distorted copies of the 86 Benchmars pages, so the pipeline's choices
// can be checked on skewed, turned and photographed pages with the same
// references and scorer. Each page gets a fixed random seed, so every run
// sees the same images.
//
// Kinds:
// - rot5, rot15: the page turned 5 or 15 degrees on a white background.
// - rot90: the page turned a quarter turn (orientation check).
// - persp: a camera tilt (corners pulled in by 4 to 9%) and a 3 degree turn.
// - photo: persp, plus a page curl, uneven light, a grey desk around the page,
//   blur, sensor noise and JPEG compression at quality 70.
//
// Synthetic distortions do not reproduce real paper curl, glare or moire; a
// real photo set is still needed.
// Usage: bun bench/distort.ts   -> bench/data/img-distorted/<kind>/<image>
// (throwaway measurement script)
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { createCanvas, loadImage, type Canvas, type Image } from "@napi-rs/canvas";
import { loadBench, pageImage } from "./load-cache.ts";

const OUT = path.join(import.meta.dir, "data/img-distorted");
export const KINDS = ["rot5", "rot15", "rot90", "persp", "photo"] as const;
type Kind = (typeof KINDS)[number];

/** Mulberry32: a small seeded generator, so each page's distortion is repeatable. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rotated(img: Image, degrees: number): Canvas {
  const r = (degrees * Math.PI) / 180, cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r));
  const w = Math.ceil(img.width * cos + img.height * sin), h = Math.ceil(img.width * sin + img.height * cos);
  const c = createCanvas(w, h), ctx = c.getContext("2d");
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, w, h);
  ctx.translate(w / 2, h / 2);
  ctx.rotate(r);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  return c;
}

/** Solves the 8-parameter homography that maps the unit square's corners to `dst` (x0,y0,...,x3,y3). */
function homography(src: number[], dst: number[]): number[] {
  const A: number[][] = [], b: number[] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y, u, v] = [src[2 * i], src[2 * i + 1], dst[2 * i], dst[2 * i + 1]];
    A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]); b.push(u);
    A.push([0, 0, 0, x, y, 1, -v * x, -v * y]); b.push(v);
  }
  for (let col = 0; col < 8; col++) {
    let piv = col;
    for (let r = col + 1; r < 8; r++) if (Math.abs(A[r][col]) > Math.abs(A[piv][col])) piv = r;
    [A[col], A[piv]] = [A[piv], A[col]]; [b[col], b[piv]] = [b[piv], b[col]];
    for (let r = 0; r < 8; r++) {
      if (r === col) continue;
      const f = A[r][col] / A[col][col];
      for (let k = col; k < 8; k++) A[r][k] -= f * A[col][k];
      b[r] -= f * b[col];
    }
  }
  return b.map((v, i) => v / A[i][i]);
}

/**
 * Draws the page through a camera: the page's corners land at `corners` in an
 * output of `w` x `h`, an optional curl bends it, and pixels outside the page
 * take `background`. Inverse mapping with bilinear sampling.
 */
function warp(img: Image, w: number, h: number, corners: number[], curl: number, background: [number, number, number]): Canvas {
  const src = createCanvas(img.width, img.height);
  src.getContext("2d").drawImage(img, 0, 0);
  const sp = src.getContext("2d").getImageData(0, 0, img.width, img.height).data;
  // Output pixel -> page coordinates: invert page -> output.
  const H = homography(corners, [0, 0, img.width, 0, img.width, img.height, 0, img.height]);
  const out = createCanvas(w, h), octx = out.getContext("2d"), od = octx.createImageData(w, h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = H[6] * x + H[7] * y + 1;
      let u = (H[0] * x + H[1] * y + H[2]) / d;
      let v = (H[3] * x + H[4] * y + H[5]) / d;
      v += curl * img.height * Math.sin((Math.PI * u) / img.width); // the page bows like an open book
      const o = (y * w + x) * 4;
      if (u < 0 || v < 0 || u >= img.width - 1 || v >= img.height - 1) {
        od.data[o] = background[0]; od.data[o + 1] = background[1]; od.data[o + 2] = background[2]; od.data[o + 3] = 255;
        continue;
      }
      const x0 = Math.floor(u), y0 = Math.floor(v), fx = u - x0, fy = v - y0;
      for (let c = 0; c < 3; c++) {
        const p = (yy: number, xx: number) => sp[(yy * img.width + xx) * 4 + c];
        od.data[o + c] = (1 - fy) * ((1 - fx) * p(y0, x0) + fx * p(y0, x0 + 1)) + fy * ((1 - fx) * p(y0 + 1, x0) + fx * p(y0 + 1, x0 + 1));
      }
      od.data[o + 3] = 255;
    }
  }
  octx.putImageData(od, 0, 0);
  return out;
}

function cameraCorners(w: number, h: number, rand: () => number): number[] {
  const jitter = (s: number) => s * (0.04 + 0.05 * rand());
  const pts = [jitter(w), jitter(h), w - jitter(w), jitter(h), w - jitter(w), h - jitter(h), jitter(w), h - jitter(h)];
  const r = (3 * Math.PI) / 180 * (rand() < 0.5 ? -1 : 1), cx = w / 2, cy = h / 2;
  for (let i = 0; i < 4; i++) {
    const x = pts[2 * i] - cx, y = pts[2 * i + 1] - cy;
    pts[2 * i] = cx + x * Math.cos(r) - y * Math.sin(r);
    pts[2 * i + 1] = cy + x * Math.sin(r) + y * Math.cos(r);
  }
  return pts;
}

/** Uneven light, sensor noise and blur over a photographed page. */
function photoFinish(c: Canvas, rand: () => number): Canvas {
  const ctx = c.getContext("2d"), { width: w, height: h } = c;
  const light = ctx.createLinearGradient(rand() * w, 0, w - rand() * w, h);
  light.addColorStop(0, "rgba(0,0,0,0)");
  light.addColorStop(1, `rgba(40,30,10,${0.18 + 0.12 * rand()})`);
  ctx.fillStyle = light;
  ctx.fillRect(0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < d.data.length; i += 4) {
    const n = (rand() - 0.5) * 18;
    for (let k = 0; k < 3; k++) d.data[i + k] = Math.max(0, Math.min(255, d.data[i + k] + n));
  }
  ctx.putImageData(d, 0, 0);
  const blurred = createCanvas(w, h), bctx = blurred.getContext("2d");
  bctx.filter = "blur(0.8px)";
  bctx.drawImage(c, 0, 0);
  return blurred;
}

async function distort(img: Image, kind: Kind, seed: number): Promise<Buffer> {
  const rand = rng(seed);
  const sign = rand() < 0.5 ? -1 : 1;
  if (kind === "rot5") return rotated(img, 5 * sign).encode("png");
  if (kind === "rot15") return rotated(img, 15 * sign).encode("png");
  if (kind === "rot90") return rotated(img, 90 * sign).encode("png");
  const w = img.width, h = img.height;
  if (kind === "persp") return warp(img, w, h, cameraCorners(w, h, rand), 0, [255, 255, 255]).encode("png");
  const desk: [number, number, number] = [96 + Math.floor(40 * rand()), 90 + Math.floor(30 * rand()), 80 + Math.floor(20 * rand())];
  const page = warp(img, w, h, cameraCorners(w, h, rand), 0.012 * (0.5 + rand()), desk);
  return photoFinish(page, rand).encode("jpeg", 70);
}

if (import.meta.main) {
  const { items } = await loadBench();
  for (const kind of KINDS) {
    await mkdir(path.join(OUT, kind), { recursive: true });
    for (const [i, it] of items.entries()) {
      const name = path.basename(it.input.src).replace(/\.[a-z]+$/i, kind === "photo" ? ".jpg" : ".png");
      const img = await loadImage(pageImage(it.input.src));
      await Bun.write(path.join(OUT, kind, name), await distort(img, kind, 1000 * (KINDS.indexOf(kind) + 1) + i));
    }
    process.stderr.write(`${kind} done\n`);
  }
}

/** The distorted file for a Benchmars item. */
export function distortedPath(kind: Kind, src: string): string {
  return path.join(OUT, kind, path.basename(src).replace(/\.[a-z]+$/i, kind === "photo" ? ".jpg" : ".png"));
}
