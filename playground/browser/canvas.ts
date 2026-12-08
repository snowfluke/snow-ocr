// The part of @napi-rs/canvas that snow-ocr's reading code calls, on the
// browser's OffscreenCanvas. The playground build maps "@napi-rs/canvas" to
// this file (playground/build.ts), so src/ runs unchanged in a Web Worker.
//
// On Node, upscale() and untilted() in src/engines/indra.ts encode a canvas to
// PNG and decode it again, because @napi-rs/canvas draws a canvas source
// without smoothing. Here toBuffer() hands back a copy of the canvas and
// loadImage() returns it, because the browser draws a canvas source with
// smoothing. The pixels can differ slightly from Node's, so the playground's
// output is not the benchmark's to the byte.

/** A snapshot of a canvas that toBuffer() returns and loadImage() accepts. */
class CanvasSnapshot {
  constructor(readonly canvas: OffscreenCanvas) {}
}

export class Canvas extends OffscreenCanvas {
  /** A copy of the canvas, standing in for Node's PNG bytes. `format` is accepted for the Node signature. */
  toBuffer(_format?: string): CanvasSnapshot {
    const copy = new OffscreenCanvas(this.width, this.height);
    copy.getContext("2d")!.drawImage(this, 0, 0);
    return new CanvasSnapshot(copy);
  }
}

export function createCanvas(width: number, height: number): Canvas {
  return new Canvas(width, height);
}

/** An image to draw: a snapshot from toBuffer(), or encoded image bytes. */
export async function loadImage(source: CanvasSnapshot | ArrayBuffer | Uint8Array): Promise<CanvasImageSource & { width: number; height: number }> {
  if (source instanceof CanvasSnapshot) return source.canvas;
  return createImageBitmap(new Blob([source as BlobPart]));
}
