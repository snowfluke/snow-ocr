// Makes assets/snow-ocr-banner.gif: snow-ocr reads assets/sample-page.png,
// and the animation shows each block it found on the page, in reading order,
// next to the Markdown that block became. All boxes and text are the real
// output of this run. Needs ffmpeg. macOS fonts (Menlo, Helvetica).
// Usage: bun scripts/banner/make-banner.ts
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createCanvas, loadImage, type SKRSContext2D } from "@napi-rs/canvas";
import { SnowOcrService } from "../../src/index.ts";
import { toMarkdown } from "../../src/page/markdown.ts";
import type { Block } from "../../src/page/types.ts";

const ROOT = path.join(import.meta.dir, "..", "..");
const PAGE = path.join(ROOT, "assets", "sample-page.png");
const OUT = path.join(ROOT, "assets", "snow-ocr-banner.gif");

const W = 1200, H = 630, FPS = 8;
/** The page is cropped below its last line and drawn in the left part. */
const CROP_HEIGHT = 1440, PAD = 15;
const scale = (H - 2 * PAD) / CROP_HEIGHT;
const PANEL_X = PAD + Math.round(1240 * scale) + PAD;
const MONO = "15px Menlo", LINE_H = 20, CHARS = 64;

const COLOR: Record<Block["kind"], string> = { heading: "#1f5fbf", text: "#5b6b7f", formula: "#c2570c", table: "#1d7f4e", figure: "#7a3fb0", code: "#5b6b7f" };
const LEFT_OUT = "#b8bcc2";

/** The block's Markdown, wrapped to the panel; an empty list for text that stays out of the Markdown. */
function markdownLines(block: Block): string[] {
  const md = toMarkdown([block]).trim();
  if (!md) return [];
  const out: string[] = [];
  for (const line of md.split("\n")) {
    // Wrap at spaces, and inside table HTML after a closing tag; a longer word is cut.
    let current = "";
    for (const word of line.split(/(?<= )|(?<=>)(?=<)/)) {
      if (current.length + word.length > CHARS && current) {
        out.push(current.trimEnd());
        current = "";
      }
      for (let w = word; w; w = w.slice(CHARS)) {
        if (w.length > CHARS) out.push(w.slice(0, CHARS));
        else current += w;
        if (w.length <= CHARS) break;
      }
    }
    out.push(current.trimEnd());
  }
  return [...out, ""];
}

const reader = new SnowOcrService({ gpu: false });
await reader.initialize();
const [page] = await reader.recognizeDocument(PAGE);
await reader.destroy();
const image = await loadImage(PAGE);

const canvas = createCanvas(W, H);
const ctx = canvas.getContext("2d");
const dir = await mkdtemp(path.join(tmpdir(), "snow-ocr-banner-"));
let frame = 0;
const save = async (count: number) => {
  const png = await canvas.encode("png");
  for (let i = 0; i < count; i++) await Bun.write(path.join(dir, `f${String(frame++).padStart(4, "0")}.png`), png);
};

function drawBox(c: SKRSContext2D, b: Block, current: boolean) {
  const color = "role" in b && b.role === "furniture" ? LEFT_OUT : COLOR[b.kind];
  const x = PAD + b.box.x0 * scale, y = PAD + b.box.y0 * scale, w = (b.box.x1 - b.box.x0) * scale, h = (b.box.y1 - b.box.y0) * scale;
  c.strokeStyle = color;
  c.lineWidth = current ? 3 : 1.5;
  c.strokeRect(x - 2, y - 2, w + 4, h + 4);
  if (current) {
    c.fillStyle = color + "22";
    c.fillRect(x - 2, y - 2, w + 4, h + 4);
  }
}

function draw(shown: number, lines: string[]) {
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, W, H);
  ctx.drawImage(image, 0, 0, 1240, CROP_HEIGHT, PAD, PAD, 1240 * scale, CROP_HEIGHT * scale);
  ctx.strokeStyle = "#d0d3d8";
  ctx.lineWidth = 1;
  ctx.strokeRect(PAD, PAD, 1240 * scale, CROP_HEIGHT * scale);
  page.blocks.slice(0, shown).forEach((b, i) => drawBox(ctx, b, i === shown - 1));

  ctx.fillStyle = "#f5f6f7";
  ctx.fillRect(PANEL_X, PAD, W - PANEL_X - PAD, H - 2 * PAD);
  ctx.fillStyle = "#5b6b7f";
  ctx.font = "bold 15px Helvetica";
  ctx.fillText("page.md", PANEL_X + 16, PAD + 26);
  ctx.font = MONO;
  ctx.fillStyle = "#16191d";
  // The newest lines stay in view, as in a terminal.
  const room = Math.floor((H - 2 * PAD - 50) / LINE_H);
  lines.slice(-room).forEach((l, i) => ctx.fillText(l, PANEL_X + 16, PAD + 56 + i * LINE_H));
}

let lines: string[] = [];
draw(0, lines);
await save(FPS);
for (let i = 0; i < page.blocks.length; i++) {
  lines = [...lines, ...markdownLines(page.blocks[i]!)];
  draw(i + 1, lines);
  await save(Math.round(FPS * 0.6));
}
await save(FPS * 3);

const ffmpeg = Bun.spawn(
  ["ffmpeg", "-y", "-loglevel", "error", "-framerate", String(FPS), "-i", path.join(dir, "f%04d.png"), "-vf", "split[a][b];[a]palettegen=max_colors=64:stats_mode=diff[p];[b][p]paletteuse=dither=none", OUT],
  { stdout: "inherit", stderr: "inherit" },
);
if ((await ffmpeg.exited) !== 0) throw new Error("ffmpeg failed");
await rm(dir, { recursive: true });
console.log(`${OUT}: ${frame} frames`);
