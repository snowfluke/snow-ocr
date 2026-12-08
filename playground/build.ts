// Builds the playground into playground/dist: the page, its worker bundle,
// ONNX Runtime Web's files, KaTeX's styles and fonts, the sample page and the
// _headers file for Cloudflare (cross-origin isolation, so ONNX Runtime can
// use threads). The worker bundle maps snow-ocr's Node-only modules to their
// browser versions in playground/browser/.
// Usage: bun playground/build.ts
import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import type { BunPlugin } from "bun";

const here = import.meta.dir;
const root = path.join(here, "..");
const dist = path.join(here, "dist");
const pkg = (name: string) => require(path.join(root, "node_modules", name, "package.json")).version as string;

/** Node-only imports and the browser module each becomes. */
const browserModules: BunPlugin = {
  name: "snow-ocr-browser",
  setup(build) {
    const to = (p: string) => ({ path: p });
    build.onResolve({ filter: /^@napi-rs\/canvas$/ }, () => to(path.join(here, "browser/canvas.ts")));
    build.onResolve({ filter: /^ppu-paddle-ocr$/ }, () => to(require.resolve("ppu-paddle-ocr/web", { paths: [root] })));
    build.onResolve({ filter: /^ppu-indra-ocr$/ }, () => to(require.resolve("ppu-indra-ocr/web", { paths: [root] })));
    // The playground runs ONNX Runtime on the CPU only. The default bundle also carries WebGPU and loads a 28 MiB .jsep.wasm, over Cloudflare's 25 MiB asset limit; the CPU bundle loads the 14 MiB .wasm.
    build.onResolve({ filter: /^onnxruntime-web$/ }, () => to(require.resolve("onnxruntime-web/wasm", { paths: [root] })));
    build.onResolve({ filter: /model-files\.ts$/ }, (args) => (args.importer.includes(`${path.sep}src${path.sep}`) ? to(path.join(here, "browser/model-files.ts")) : undefined));
  },
};

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

const cacheName = `snow-ocr-models-paddle${pkg("ppu-paddle-ocr")}-indra${pkg("ppu-indra-ocr")}`;
/** MB each mode downloads on a first visit, measured in Chrome with an empty cache: quick mode 35, both modes 288 (2026-12-08). Document mode counts only the models quick mode does not share. */
const DOWNLOAD_MB = { document: 253, quick: 35 };
for (const [entry, extra] of [["worker.ts", [browserModules]], ["app.ts", []]] as const) {
  const result = await Bun.build({
    entrypoints: [path.join(here, entry)],
    outdir: dist,
    target: "browser",
    format: "esm",
    minify: true,
    sourcemap: "linked",
    plugins: [...extra],
    // The engine packages import Node builtins only behind a Node check; left external, the browser never loads them.
    external: ["module", "fs", "fs/promises", "path", "url", "os", "crypto", "node:*"],
    define: { MODEL_CACHE_NAME: JSON.stringify(cacheName), DOC_MB: String(DOWNLOAD_MB.document), QUICK_MB: String(DOWNLOAD_MB.quick), "process.env.NODE_ENV": '"production"' },
  });
  if (!result.success) throw new AggregateError(result.logs, `building ${entry} failed`);
}

const ort = path.join(root, "node_modules/onnxruntime-web/dist");
await mkdir(path.join(dist, "ort"));
for (const f of ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"]) await cp(path.join(ort, f), path.join(dist, "ort", f));
for (const f of ["index.html", "app.css", "favicon.svg", "_headers"]) await cp(path.join(here, f), path.join(dist, f));
const katex = path.join(root, "node_modules/katex/dist");
await mkdir(path.join(dist, "katex"));
await cp(path.join(katex, "katex.min.css"), path.join(dist, "katex/katex.min.css"));
await cp(path.join(katex, "fonts"), path.join(dist, "katex/fonts"), { recursive: true });
// The worker reads sample-page.png once when it opens document mode; the page offers all three as samples.
await cp(path.join(root, "assets/sample-page.png"), path.join(dist, "sample-page.png"));
await mkdir(path.join(dist, "samples"));
for (const f of ["sample-page.png", "sample-page.pdf", "sample-photo.jpg"]) await cp(path.join(root, "assets", f), path.join(dist, "samples", f));
console.log(`playground/dist built (model cache ${cacheName})`);
