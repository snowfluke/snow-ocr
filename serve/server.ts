// REST server for the Docker image: one SnowOcr pool behind four routes.
//
//   POST /v1/ocr   an image or a PDF, as multipart field "file" or as the raw
//                  body; returns { markdown, pages }, or Markdown text with
//                  ?format=markdown
//   POST /v1/lines the same upload read as text lines (recognize); returns
//                  { text, pages } with each line's box and confidence, or
//                  plain text with ?format=text
//   GET  /health   200 while the process runs
//   GET  /ready    200 after the warm-up page, 503 before
//
// Settings (environment): PORT (8080), SNOW_OCR_MODE (document | quick),
// SNOW_OCR_WORKERS (default: from CPU cores and memory), SNOW_OCR_GPU=0 to
// keep to the CPU, MAX_UPLOAD_MB (50).
import { fileURLToPath } from "node:url";
import { SnowOcr } from "../src/index.ts";

type Settings = { port: number; mode: "document" | "quick"; workers: number | undefined; gpu: boolean; maxUploadBytes: number };

/** Reads and checks the environment once, at start. */
function settingsOf(env: NodeJS.ProcessEnv): Settings {
  const mode = env.SNOW_OCR_MODE ?? "document";
  if (mode !== "document" && mode !== "quick") throw new Error(`SNOW_OCR_MODE must be document or quick, got ${mode}`);
  const number = (name: string, fallback: number | undefined) => {
    const raw = env[name];
    if (raw === undefined || raw === "") return fallback;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1) throw new Error(`${name} must be a whole number of at least 1, got ${raw}`);
    return n;
  };
  return {
    port: number("PORT", 8080)!,
    mode,
    workers: number("SNOW_OCR_WORKERS", undefined),
    gpu: env.SNOW_OCR_GPU !== "0",
    maxUploadBytes: number("MAX_UPLOAD_MB", 50)! * 1024 * 1024,
  };
}

const json = (status: number, body: unknown) => Response.json(body, { status });

/** The uploaded file's bytes, or an error response. */
async function uploadOf(req: Request, maxBytes: number): Promise<Uint8Array | Response> {
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > maxBytes) return json(413, { error: `upload larger than ${maxBytes / 1024 / 1024} MB` });
  let bytes: Uint8Array;
  if ((req.headers.get("content-type") ?? "").startsWith("multipart/form-data")) {
    const file = (await req.formData()).get("file");
    if (!(file instanceof Blob)) return json(400, { error: 'multipart body needs a "file" field' });
    bytes = new Uint8Array(await file.arrayBuffer());
  } else {
    bytes = new Uint8Array(await req.arrayBuffer());
  }
  if (bytes.length === 0) return json(400, { error: "empty upload" });
  if (bytes.length > maxBytes) return json(413, { error: `upload larger than ${maxBytes / 1024 / 1024} MB` });
  return bytes;
}

/** The read's result, or a 422 that names why the file could not be read: an unreadable file is the caller's problem. */
async function readOr422<T>(read: () => Promise<T>): Promise<T | Response> {
  try {
    return await read();
  } catch (e) {
    return json(422, { error: e instanceof Error ? e.message : String(e) });
  }
}

const settings = settingsOf(process.env);
const ocr = SnowOcr.create({ mode: settings.mode, workers: settings.workers, gpu: settings.gpu, onNotice: (n) => console.error(`snow-ocr: ${n.kind}: ${n.message}`) });
let ready = false;

const server = Bun.serve({
  port: settings.port,
  maxRequestBodySize: settings.maxUploadBytes + 1024 * 1024,
  async fetch(req) {
    const url = new URL(req.url);
    if (req.method === "GET" && url.pathname === "/health") return json(200, { status: "ok" });
    if (req.method === "GET" && url.pathname === "/ready") return ready ? json(200, { status: "ready" }) : json(503, { status: "warming up" });
    if (url.pathname !== "/v1/ocr" && url.pathname !== "/v1/lines") return json(404, { error: "not found" });
    if (req.method !== "POST") return json(405, { error: "use POST" });
    const upload = await uploadOf(req, settings.maxUploadBytes);
    if (upload instanceof Response) return upload;
    if (url.pathname === "/v1/lines") {
      const pages = await readOr422(() => ocr.recognize(upload));
      if (pages instanceof Response) return pages;
      const text = pages.map((p) => p.text).join("\n\n");
      if (url.searchParams.get("format") === "text") return new Response(text, { headers: { "content-type": "text/plain; charset=utf-8" } });
      return json(200, { text, pages });
    }
    const pages = await readOr422(() => ocr.recognizeDocument(upload));
    if (pages instanceof Response) return pages;
    const markdown = pages.map((p) => p.markdown).join("\n\n---\n\n");
    if (url.searchParams.get("format") === "markdown") return new Response(markdown, { headers: { "content-type": "text/markdown; charset=utf-8" } });
    return json(200, { markdown, pages: pages.map(({ markdown, source, rotation, width, height, timings }) => ({ markdown, source, rotation, width, height, timings })) });
  },
});

const d = ocr.device;
console.error(`snow-ocr serve: http://0.0.0.0:${server.port}, ${settings.mode} mode, ${d.maxWorkers} worker(s) x ${d.threadsPerWorker} thread(s), ${d.gpu ? `GPU ${d.gpu.name}` : "CPU"}`);

// One page before /ready: starts a worker and loads its models, so the first request does not wait for them.
await ocr.recognizeDocument(fileURLToPath(new URL("../assets/sample-page.png", import.meta.url)));
ready = true;
console.error("snow-ocr serve: ready");

const stop = async () => {
  server.stop();
  await ocr.close();
  process.exit(0);
};
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
