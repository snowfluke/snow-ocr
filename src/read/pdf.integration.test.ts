// Loads both engines (about 2.5 GB), so it is slow; run it alone with
// `bun test src/read`. It checks the two PDF paths and that a scanned page
// still comes back fused through ppu-paddle-ocr's PDF reader (its typed
// pass-through of the recognizer's fields, pdf-reader.ts).
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { sessionSettings } from "../engines/session.ts";
import { deviceProfile } from "../device/profile.ts";
import { closeEngines, openEngines, type Engines } from "./page-reader.ts";
import { readPdf } from "./pdf-reader.ts";

/** A one-page PDF built by hand: `content` is the page's drawing operators. */
function pdf(content: string, extra: { image?: { bytes: Uint8Array; width: number; height: number } } = {}): Uint8Array {
  const enc = new TextEncoder();
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (p: string | Uint8Array) => {
    const b = typeof p === "string" ? enc.encode(p) : p;
    parts.push(b);
    length += b.length;
  };
  const obj = (n: number, body: (string | Uint8Array)[]) => {
    offsets[n] = length;
    push(`${n} 0 obj\n`);
    body.forEach(push);
    push("\nendobj\n");
  };
  push("%PDF-1.4\n");
  obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
  obj(2, ["<< /Type /Pages /Kids [3 0 R] /Count 1 >>"]);
  obj(3, ["<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /XObject << /Im0 6 0 R >> >> >>"]);
  obj(4, [`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
  obj(5, ["<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>"]);
  const img = extra.image;
  if (img) obj(6, [`<< /Type /XObject /Subtype /Image /Width ${img.width} /Height ${img.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${img.bytes.length} >>\nstream\n`, img.bytes, "\nendstream"]);
  else obj(6, ["<< /Type /XObject /Subtype /Form /BBox [0 0 1 1] /Length 0 >>\nstream\n\nendstream"]);
  const xref = length;
  push(`xref\n0 7\n0000000000 65535 f \n${offsets.slice(1).map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`);
  push(`trailer\n<< /Size 7 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) (out.set(p, at), (at += p.length));
  return out;
}

let engines: Engines;
beforeAll(async () => {
  const device = deviceProfile("document", { gpu: false, workers: 1 });
  engines = await openEngines("document", { ...sessionSettings(device), onSessionFallback: () => {} }, null);
}, 120_000);
afterAll(async () => closeEngines(engines));

const collect = async (bytes: Uint8Array) => {
  const pages = [];
  for await (const p of readPdf(engines, bytes)) pages.push(p);
  return pages;
};

describe("readPdf in document mode", () => {
  test("keeps a digital page's text layer", async () => {
    const pages = await collect(pdf("BT /F1 28 Tf 72 700 Td (Quarterly revenue grew by twelve percent) Tj ET"));
    expect(pages).toHaveLength(1);
    expect(pages[0].source).toBe("text-layer");
    expect(pages[0].markdown).toContain("Quarterly revenue grew by twelve percent");
  }, 120_000);

  test("reads a scanned page with snow-ocr's page reader", async () => {
    const jpeg = new Uint8Array(await readFile(fileURLToPath(new URL("../../bench/data/img/PPT_all655920_page_008.jpg", import.meta.url))));
    const { loadImage } = await import("@napi-rs/canvas");
    const im = await loadImage(Buffer.from(jpeg));
    const pages = await collect(pdf("q 612 0 0 792 0 0 cm /Im0 Do Q", { image: { bytes: jpeg, width: im.width, height: im.height } }));
    expect(pages).toHaveLength(1);
    // A slide Indra reads confidently: the page route keeps Indra's reading.
    expect(pages[0].source).toBe("indra");
    expect(pages[0].markdown).toContain("May I help you?");
  }, 180_000);
});

describe("readPdf in quick mode", () => {
  test("keeps the text layer and reads a scanned page with Indra", async () => {
    const device = deviceProfile("quick", { gpu: false, workers: 1 });
    const quick = await openEngines("quick", { ...sessionSettings(device), onSessionFallback: () => {} }, null);
    try {
      const read = async (bytes: Uint8Array) => {
        const out = [];
        for await (const p of readPdf(quick, bytes)) out.push(p);
        return out;
      };
      const digital = await read(pdf("BT /F1 28 Tf 72 700 Td (Quarterly revenue grew by twelve percent) Tj ET"));
      expect(digital[0].source).toBe("text-layer");
      expect(digital[0].markdown).toContain("Quarterly revenue grew by twelve percent");
      expect([digital[0].width, digital[0].height]).toEqual([1700, 2200]); // US letter at 200 dpi

      const jpeg = new Uint8Array(await readFile(fileURLToPath(new URL("../../bench/data/img/PPT_all655920_page_008.jpg", import.meta.url))));
      const { loadImage } = await import("@napi-rs/canvas");
      const im = await loadImage(Buffer.from(jpeg));
      const scanned = await read(pdf("q 612 0 0 792 0 0 cm /Im0 Do Q", { image: { bytes: jpeg, width: im.width, height: im.height } }));
      expect(scanned[0].source).toBe("indra");
      expect(scanned[0].markdown).toContain("May I help you?");
    } finally {
      await closeEngines(quick);
    }
  }, 180_000);
});
