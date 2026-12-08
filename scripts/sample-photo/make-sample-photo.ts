// Makes assets/sample-photo.jpg, the playground's curled-page sample: the
// project's own sample page bowed like an open book page, narrowed towards one
// side as if photographed at an angle, shaded in its fold and turned 2 degrees
// on a desk. A synthetic photo, so the playground ships no third-party image.
// Usage: bun scripts/sample-photo/make-sample-photo.ts
import path from "node:path";
import { createCanvas, loadImage } from "@napi-rs/canvas";

const root = path.join(import.meta.dir, "../..");
const page = await loadImage(path.join(root, "assets/sample-page.png"));
const W = page.width, H = page.height;
/** How far the middle of the page bows down, and how much narrower its right edge is, as shares of its height. */
const BOW = 0.035, KEYSTONE = 0.07;
const STRIP = 2;

const out = createCanvas(Math.round(W * 1.18), Math.round(H * 1.16));
const ctx = out.getContext("2d");
ctx.fillStyle = "#5b4a3c";
ctx.fillRect(0, 0, out.width, out.height);
ctx.translate(out.width / 2, out.height / 2);
ctx.rotate((2 * Math.PI) / 180);
ctx.translate(-W / 2, -H / 2);
for (let x = 0; x < W; x += STRIP) {
  const t = x / W;
  const h = H * (1 - KEYSTONE * t);
  const y = (H - h) / 2 + H * BOW * Math.sin(Math.PI * t);
  ctx.drawImage(page, x, 0, STRIP, H, x, y, STRIP + 0.5, h);
  // The fold side is darker, as paper turned from the light.
  ctx.fillStyle = `rgba(30, 20, 10, ${(0.16 * Math.pow(t, 2)).toFixed(3)})`;
  ctx.fillRect(x, y, STRIP, h);
}
await Bun.write(path.join(root, "assets/sample-photo.jpg"), out.toBuffer("image/jpeg", 88));
console.log(`assets/sample-photo.jpg ${out.width}x${out.height}`);
