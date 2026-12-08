# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

The library is TypeScript on Bun and Node. The playground is a static page built from `playground/` with `bun playground/build.ts`, run in a Web Worker on ONNX Runtime Web, and hosted on Cloudflare Workers static assets (`wrangler.jsonc`, `playground/_headers`), as the ppu-indra-ocr playground is. The user deploys it with their account.

## Users

Developers who are deciding whether to use snow-ocr in their own document pipeline. In the playground they read their own images and PDFs, look at the Markdown, and then install snow-ocr from npm, as the CLI binary or as the Docker image.

## Product Purpose

snow-ocr turns document images and PDFs into Markdown, with tables as HTML and math as LaTeX. It fuses two OCR engines, ppu-paddle-ocr and ppu-indra-ocr, so each page gets the better engine's reading where they differ. Success is a higher word F1 than other OCR systems on the Benchmars OCR pages, at a speed that runs on an ordinary CPU.

## Positioning

It runs fully on a CPU (or an NVIDIA GPU when present) with no cloud service and no large model, and on the 86 Benchmars OCR pages it scores word F1 0.9608 against 0.9573 for Unlimited-OCR-2 with SGLang (bench/RESULTS.md). In the playground, a file never leaves the browser: only the models download.

## Operating Context

Two read modes: document (both engines: layout, tables, formulas, photo flattening with ArbDR) and quick (Indra only). In the browser, quick mode downloads 35 MB of models when the page opens and document mode 253 MB more in the background (288 MB in all, measured 2026-12-08); the worker keeps them in Cache Storage, so a second visit reads from the cache. A page takes about 5 s in document mode on an 8-core laptop once the models are loaded.

## Capabilities and Constraints

- Inputs: PNG, JPEG, WebP and PDF. Outputs: Markdown per page.
- The Indra model weights are under Datalab's modified OpenRAIL-M license, with use restrictions; every surface that runs them carries that warning.
- The browser output can differ slightly from Node's (canvas smoothing), so the benchmark figures belong to the Node package, not to the playground.
- Undecided: the playground's public URL.

## Brand Commitments

- Name: snow-ocr, lower case.
- Interface and docs text follows the user's UI copy rules (CLAUDE.md) and ASD-STE100 for manuals.
- Apache-2.0 for the code.

## Evidence on Hand

- Benchmark results: bench/RESULTS.md, README.md.
- Sample page: assets/sample-page.png and .pdf (an original page written for the project).
- Banner: assets/snow-ocr-banner.gif.
- No testimonials, users or customers exist; do not invent them.

## Product Principles

- Show measured numbers only, with their source.
- The user's file stays on their machine.
- One rule in one place: the playground runs the library's own reading code, not a copy.
