# <img src="assets/logo.svg" width="40" height="40" alt=""> snow-ocr

[![npm version](https://img.shields.io/npm/v/snow-ocr)](https://www.npmjs.com/package/snow-ocr) [![npm downloads](https://img.shields.io/npm/dw/snow-ocr)](https://www.npmjs.com/package/snow-ocr) [![CI](https://github.com/snowfluke/snow-ocr/actions/workflows/ci.yml/badge.svg)](https://github.com/snowfluke/snow-ocr/actions/workflows/ci.yml) [![Docker image](https://img.shields.io/badge/ghcr.io-snow--ocr-blue?logo=docker)](https://github.com/snowfluke/snow-ocr/pkgs/container/snow-ocr) [![License: Apache-2.0](https://img.shields.io/npm/l/snow-ocr)](./LICENSE)

snow-ocr reads images and PDF files and writes each page as Markdown, with tables as HTML and math as LaTeX. It fuses two OCR engines, [ppu-paddle-ocr](https://github.com/PT-Perkasa-Pilar-Utama/ppu-paddle-ocr) and [ppu-indra-ocr](https://github.com/PT-Perkasa-Pilar-Utama/ppu-indra-ocr), line by line. It runs on the CPU, and on an NVIDIA GPU on Linux x64 and on the NVIDIA GB10 (Linux ARM64).

![snow-ocr reads a page with a heading, a formula and a table, and writes Markdown](https://raw.githubusercontent.com/snowfluke/snow-ocr/main/assets/snow-ocr-banner.gif)

> [!WARNING]
> The Indra model weights are Datalab's, under a modified OpenRAIL-M license, not under Apache-2.0. Read [ppu-indra-ocr's LICENSE-STATUS.md](https://github.com/PT-Perkasa-Pilar-Utama/ppu-indra-ocr/blob/main/LICENSE-STATUS.md) before you use snow-ocr. The Docker image contains these weights.

## Results

Word F1 on the [Benchmars](https://benchmars.devoutsys.com/) OCR set, as the site published it on 2026-12-16. The set has 1,565 English pages: 755 from OmniDocBench, 420 from ParseBench and 390 from DocParsingBench.

| Engine | Word F1 | OmniDocBench | ParseBench | DocParsingBench | Pages per minute |
|---|---|---|---|---|---|
| Unlimited-OCR-2, SGLang, on an NVIDIA GB10 GPU | **0.9377** | **0.9538** | **0.9268** | 0.9186 | 7.0 |
| snow-ocr 1.2.0, on the CPU | 0.9366 | 0.9506 | 0.9117 | **0.9365** | 40.8 |
| snow-ocr 1.0.0, on the CPU (site run of 2026-12-10) | 0.9238 | 0.9425 | 0.9077 | 0.9049 | 48.9 |
| Indra OCR 1.2 alone | 0.8860 | 0.8735 | 0.9116 | 0.8825 | 93.6 |
| PaddleOCR Document, PP-OCRv6 medium | 0.8855 | 0.8882 | 0.8847 | 0.8811 | 5.4 |

The rules of snow-ocr were tuned on most of these pages. 245 OmniDocBench pages were never used to tune it, and the site gives every engine's score on them: snow-ocr 1.2.0 0.9449, Unlimited-OCR-2 0.9487.

The table below is our measurement on the pages we hold, with the site's scoring rules: a document read on the CPU of a 6-core laptop, 5 workers of 2 threads. [bench/README.md](bench/README.md) tells how we measured, and [bench/RESULTS.md](bench/RESULTS.md) has every run.

| Set | snow-ocr 1.0.0 | 1.1.0 | This version (1.2.0) |
|---|---|---|---|
| 85 OmniDocBench pages of the first Benchmars set | 0.9608 | 0.9623 | 0.9622 |
| 175 other OmniDocBench pages | 0.9418 | 0.9556 | 0.9564 |
| 244 more OmniDocBench pages | 0.9405 | 0.9444 | 0.9470 |
| 379 English DocParsingBench pages | 0.9044 | 0.9363 | 0.9364 |
| 461 ParseBench text pages, Latin script, rendered as the site renders them | 0.8792 | not read | 0.8870 |
| 130 DocUNet document photos (cropped to the page), against an earlier version's reading of the flat scans | 0.8547 | 0.8512 | not read |
| The same photos taken sideways (126 portrait photos turned a quarter) | 0.8358 | 0.8480 | not read |

1.1.0 read 37 to 46 pages per minute on the OmniDocBench and DocParsingBench sets, 80 on ParseBench and 28 to 37 on the photos. On the Benchmars machine, 1.2.0 reads 17% fewer pages per minute than 1.0.0 (40.8 against 48.9) and uses 31% more CPU time a page (4.01 s against 3.07 s). Part of the cause is that Paddle's layout now checks the pages Indra reads alone for chart text.

The rules of 1.1.0 and this version were tuned on the first five sets; the first 244 pages were read for the first time with 1.1.0. The 245 OmniDocBench pages of the last test were not read by us; the site reads them. On the ParseBench pages, most of the gain over 1.0.0 is on the 72 pages that our analyses looked at; on the other 389 it is 0.0006 a page. Our 461 ParseBench pages include 12 sparse pages, and the site's 420 include 2 of them, so the site's ParseBench gain (+0.0040) is half of ours. The ParseBench images are 200 dpi PNG renders, which give the site's published output for 1.0.0 on all 40 of its sample pages; until 1.1.0 we read JPEG renders, on which 1.1.0 scored 0.8823 and this version 0.8860. Quick mode reads the DocParsingBench pages at 0.8925 and the ParseBench pages at 0.8821 (both 1.1.0, JPEG renders), at 2 to 3 times the pages per minute.

Text lines (`ocr`, `recognize`): word F1 of each page's lines, against the same references. Text lines have no layout, tables or math, so they score lower than a document read of the same pages.

| Set | Text lines | Indra alone |
|---|---|---|
| 86 Benchmars originals | 0.8891 | 0.8819 |
| 130 DocUNet document photos | 0.7931 | 0.7849 |
| The 86 Benchmars pages turned 90 degrees | 0.8768 | 0.8510 |
| The 86 Benchmars pages as synthetic phone photos (curl, perspective, blur) | 0.7046 | 0.7219 |

## Install

| Use | Command |
|---|---|
| Library (Node.js 22+ or Bun 1.4+) | `npm install snow-ocr` |
| Command line, no runtime | Download `snow-ocr-<platform>` from the [latest release](https://github.com/snowfluke/snow-ocr/releases/latest) |
| REST server | `docker run -p 8080:8080 ghcr.io/snowfluke/snow-ocr` |
| REST server with an NVIDIA GPU | `docker run --gpus all -p 8080:8080 ghcr.io/snowfluke/snow-ocr:cuda` |
| Library on an NVIDIA GB10 (Linux ARM64) | `npm install snow-ocr`, then `npx snow-ocr install-cuda` once |

- The library and the binary download the models into `~/.cache` on the first read. The Docker image contains them.
- Each worker needs about 2.7 GB of memory (2 GB in quick mode).
- On Linux x64, the library uses an NVIDIA GPU when the machine has the NVIDIA driver, the CUDA 13 runtime and cuDNN 9. With Bun, also run `bun pm trust onnxruntime-node`.
- On the GB10, onnxruntime-node installs a build without CUDA. `snow-ocr install-cuda` downloads a build with CUDA that this repository makes (87 MB) and puts it in place of that build. It needs the same driver and libraries, and a DGX Spark does not have cuDNN until you install it: `sudo apt install libcudnn9-cuda-13`. The command ends with checks: the libraries that the CUDA build needs, the driver version, and one convolution on the GPU. It names what is missing, and you can run it again after you install a library. To go back to the CPU build, install onnxruntime-node again. The [benchmark guide](#benchmark-guide) has the other GPU setups.

## Command line

```sh
npx snow-ocr page.jpg                 # print the page as Markdown
npx snow-ocr report.pdf --out result/ # write result/report.md
npx snow-ocr *.png --json             # pages with blocks and boxes
npx snow-ocr id-card.jpg --lines      # print the text lines only
```

| Option | Effect |
|---|---|
| `--lines` | Text lines only, with no layout. With `--json`, each line has its box and confidence |
| `--quick` | Indra only: faster, less accurate |
| `--workers <n>` | Number of worker processes |
| `--no-gpu` | Use only the CPU |
| `--json` | Print the pages as JSON |
| `--out <dir>` | Write one file for each input |

`npx snow-ocr install-cuda` (Linux ARM64 with an NVIDIA GB10 only) installs ONNX Runtime with CUDA, so that the next reads use the GPU. The first line of a read names the GPU, or it says `CPU`.

With the release binary, use `./snow-ocr-linux-x64` (or the name for your platform) instead of `npx snow-ocr`.

## Library

snow-ocr reads a file in one of two ways:

| Read | Use it for | Each page has |
|---|---|---|
| Document | Pages of books, papers, reports and scans | `markdown`, and `blocks` in reading order: headings, paragraphs, tables as HTML, formulas as LaTeX |
| Text lines | Screenshots, cards, forms, labels, signs | `text`, and `lines`, each with `text`, `box` and `confidence` |

Read one file with one call:

```ts
import { ocr, ocrDocument } from "snow-ocr";

const [card] = await ocr("id-card.jpg");
for (const line of card.lines) console.log(line.text, line.box, line.confidence);

const [page] = await ocrDocument("page.png");
console.log(page.markdown);
```

Each call loads the models and releases them after the read, which takes seconds. To read more than one file, keep the models loaded.

Read many files with a pool of worker processes:

```ts
import { SnowOcr } from "snow-ocr";

const ocr = SnowOcr.create();
const pages = await ocr.recognizeDocument("scan.pdf");
const lines = await ocr.recognize("screenshot.png");
await ocr.close();
```

Send all files at once with `Promise.all`, and the pool reads them in parallel.

Read in the calling process, one file at a time:

```ts
import { SnowOcrService } from "snow-ocr";

const reader = new SnowOcrService({ threads: 4 });
await reader.initialize();
const [page] = await reader.recognizeDocument("page.png");
await reader.destroy();
```

| Function or method | Returns |
|---|---|
| `ocr(file)`, `recognize(file)` | Text pages: `text`, `lines`, `confidence` (the mean of the lines), `rotation`, `width`, `height`, `timings` |
| `ocrDocument(file)`, `recognizeDocument(file)` | Document pages: `markdown`, `blocks`, `source`, `rotation`, `width`, `height`, `timings` |

- `file` is a file path, a `Uint8Array` or an `ArrayBuffer`. An image gives one page. A PDF gives one page for each PDF page.
- The boxes of text lines are on the image as given, also when snow-ocr turned the page to read it. For a PDF, they are on the page drawn at 200 dpi.
- `read()` is the old name of `recognizeDocument()`. It still works.

| Option | Default | Effect |
|---|---|---|
| `mode` | `"document"` | `"quick"` uses Indra only. Text lines are the same in both modes, and quick mode loads fewer models |
| `workers` (`SnowOcr`) | from CPU cores and memory | Number of worker processes |
| `threads` (`SnowOcrService`) | 4 or fewer | ONNX threads for each model |
| `gpu` | `true` | `false` uses only the CPU |
| `onNotice` | none | Gets a message when the GPU falls back to the CPU |

## REST server

```sh
docker run -p 8080:8080 ghcr.io/snowfluke/snow-ocr
curl -F file=@page.png "http://localhost:8080/v1/ocr?format=markdown"
```

| Route | Result |
|---|---|
| `POST /v1/ocr` | An image or a PDF, as the multipart field `file` or as the body. Returns `{ markdown, pages }`, or Markdown with `?format=markdown` |
| `POST /v1/lines` | The same upload, read as text lines. Returns `{ text, pages }` with the lines, boxes and confidence, or plain text with `?format=text` |
| `GET /health` | 200 when the server runs |
| `GET /ready` | 200 when the server has read its first page |

Settings: `PORT` (8080), `SNOW_OCR_MODE` (`document` or `quick`), `SNOW_OCR_WORKERS`, `MAX_UPLOAD_MB` (50).

| Tag | Platforms | Device |
|---|---|---|
| `latest`, `<version>` | `linux/amd64`, `linux/arm64` | CPU only |
| `cuda`, `<version>-cuda` | `linux/amd64` | Uses the GPU with `--gpus all`, and the CPU without it. 6.5 GB, with CUDA 13 and cuDNN 9 |

## Playground

The playground reads files with snow-ocr in your browser, and your file stays on your computer. Only the models download: 35 MB for quick mode when the page opens, then 253 MB for document mode in the background. You can pause or cancel the second download.

To run the playground on your computer:

```bash
bun install
bun run playground
```

Then open http://localhost:5173. Point at a block of the Markdown to see its region on the page.

## Benchmark guide

This guide is for [Benchmars](https://benchmars.devoutsys.com/) and other benchmark runs. snow-ocr chooses its setup from the machine. You do not set it.

| Machine | What snow-ocr does |
|---|---|
| Linux x64 with an NVIDIA GPU: npm package, release binary, or the `:cuda` image with `--gpus all` | Paddle's layout model and ArbDR on the GPU, for as many workers as the GPU memory permits (1.6 GB each). All other models on the CPU |
| Linux ARM64 with an NVIDIA GB10: npm package, after `snow-ocr install-cuda` | The same as Linux x64 |
| Linux ARM64 release binary and image, macOS, Windows, the CPU image | CPU only |

On every machine, the pool starts workers when files wait, and stops a worker after 30 seconds without work:

- Workers: the CPU cores divided by 2, or the memory minus 2 GB divided by 2.7 GB, whichever is smaller.
- Threads for each worker: the CPU cores divided by the workers, 4 at most.
- A PDF is shared between the workers, in runs of pages, two runs for each worker.
- Example: 20 cores and 120 GB give 10 workers with 2 threads each.

To get the GPU:

| Install | You need |
|---|---|
| npm package | An NVIDIA driver, the CUDA 13 runtime and cuDNN 9. With Bun, also run `bun pm trust onnxruntime-node`, because Bun does not run the script that downloads ONNX Runtime's CUDA provider |
| npm package on Linux ARM64 (GB10 only) | The same driver and libraries: on DGX OS, `sudo apt install cuda-libraries-13-0 libcudnn9-cuda-13` (cuDNN is not installed there by default). Then run `npx snow-ocr install-cuda` (or `bunx snow-ocr install-cuda`) once in the project. onnxruntime-node has no CUDA build for ARM64, so this command downloads one that this repository builds (87 MB) and puts it in place of the package's CPU build. Then it checks the libraries, the driver and one convolution on the GPU. An ONNX Runtime user [reports](https://forums.developer.nvidia.com/t/gb10-dgx-spark-cudnn-fe-failure-11-and-cublas-status-internal-error-under-batch-load-fixed-by-driver-580-173/380948) cuDNN and cuBLAS failures under load with drivers 580.95.05 and 580.126.09, and none with DGX OS 7.5.0 (driver 580.142 and later). To go back to the CPU build, install onnxruntime-node again |
| Release binary on Linux x64 | The same driver and libraries. On the first run the binary downloads the CUDA provider (245 MB, once) into `~/.cache/snow-ocr`. `--no-gpu` skips it |
| `:cuda` image | An NVIDIA driver and the NVIDIA Container Toolkit. The image contains CUDA and cuDNN |

The first line of `snow-ocr page.png` and of the server's log names the GPU, or it says `CPU`.

To measure:

| Measurement | Use |
|---|---|
| Pages per minute | `SnowOcr.create()`, then send all files at once to `recognizeDocument` (`Promise.all`) |
| Time for one page | `SnowOcrService`, one `recognizeDocument` at a time |

```ts
import { SnowOcr, SnowOcrService } from "snow-ocr";

const files = ["page-001.png", "page-002.png"]; // the benchmark's page files

// Pages per minute: the pool reads all files in parallel.
const ocr = SnowOcr.create();
// Not timed. The first read downloads the models into ~/.cache (once for each machine) and loads them.
await ocr.recognizeDocument(files[0]);
// Not timed. One read for each worker starts the other workers, which load the downloaded models.
await Promise.all(Array.from({ length: ocr.device.maxWorkers }, () => ocr.recognizeDocument(files[0])));
const start = performance.now();
const pages = await Promise.all(files.map((file) => ocr.recognizeDocument(file)));
const minutes = (performance.now() - start) / 60_000;
console.log(`${(files.length / minutes).toFixed(1)} pages per minute`);
await ocr.close();

// Time for one page: one process, one page at a time.
const reader = new SnowOcrService();
await reader.initialize();
await reader.recognizeDocument(files[0]); // not timed: the first read loads the models (and downloads them if no read did)
for (const file of files) {
  const t = performance.now();
  const [page] = await reader.recognizeDocument(file);
  console.log(`${file}: ${Math.round(performance.now() - t)} ms`, page.markdown.length);
}
await reader.destroy();
```

Save the code as `bench.mjs` and run it with Bun (`bun bench.mjs`) or Node.js 22 or later (`node bench.mjs`). We measured every figure in this README with Bun. Node.js 25 gave the same scores on 10 of the original pages: 8 pages had the same Markdown, and 2 had differences only in LaTeX. We did not measure the speed with Node.js.

- Read one page first and do not time it, as the code does. The first read on a machine downloads the models (about 250 MB in document mode) into `~/.cache`, and each new worker loads them.
- In a container with CPU or memory limits, set the workers yourself (`workers`, or `SNOW_OCR_WORKERS` for the Docker image). The pool counts the cores and memory of the host.
- On one page at a time with 4 threads, the slowest page of the 86 took 7.15 times the median time.

## How it works

### Document read

Indra reads each page first. When the page is a bent photo, [ArbDR](https://github.com/chaoyunwang/ArbDR) flattens it and Indra reads it again. When fewer than 30% of Indra's lines are below confidence 0.97 and the page has no math and no table, its reading is the result; so is a page in a script that Paddle's recognizer cannot read (Hebrew, Arabic, Cyrillic, Indic scripts, Thai). A page whose print is set sideways, such as a wide table turned a quarter, is turned first. When dense print makes Indra's detector merge lines, Indra reads the page again with a larger detector input. A page with print smaller than 10 px is drawn at twice its size first. Other pages go through Paddle's document pipeline (layout, tables, formulas), with Indra's lines and confident readings inside it. When a text block of that layout has few lines in it, Indra reads the block's crop, where it finds lines that its detector missed on the whole page. Then fusion rules fix word breaks, inline math and common misreadings. [docs/how-it-works.md](docs/how-it-works.md) shows each stage, the model it uses and why.

```mermaid
flowchart TD
  input["Image or PDF page"] --> layer{"PDF page with a text layer<br>that passes the checks?"}
  layer -- yes --> pdftext["PDF text, no OCR"]
  layer -- no --> mode{"Mode"}
  mode -- quick --> qside{"Print set sideways?"}
  qside -- yes --> qsideread["Page turned a quarter,<br>Indra reads it again"]
  qside -- no --> qdense{"Lines merged at Indra's detector size?"}
  qsideread --> qdense
  qdense -- yes --> qdenseread["Indra reads the page again<br>with its detector at 1,536 px"]
  qdense -- no --> qsmall{"Indra's median line height<br>below 10 px?"}
  qdenseread --> qsmall
  qsmall -- yes --> big["Indra reads the page at 2x size"]
  qsmall -- no --> quick["Indra reads the page"]
  mode -- document --> indra["Indra reads the whole page:<br>turn, tilt, lines with confidence, inline math"]
  indra --> lying{"Indra reads the page as<br>lying a quarter turn?"}
  lying -- yes --> upright["Page turned upright, Indra reads it again.<br>When Indra then reads it as upright,<br>Paddle does not turn it again"]
  lying -- no --> side{"Print set sideways: 10 lines or fewer, and<br>the page turned a quarter shows text lines?"}
  side -- yes --> sideread["Page turned a quarter,<br>Indra reads it again"]
  side -- no --> bent{"Bent more than 2 degrees<br>(a landscape page turned to portrait)?"}
  upright --> bent
  sideread --> bent
  bent -- yes --> flat["ArbDR flattens the page, Indra reads it again.<br>A landscape page stays flattened only when<br>Indra is much surer of it"]
  bent -- no --> tilt{"Tilted 1 degree or more?"}
  flat --> tilt
  tilt -- yes --> turn["Page turned back,<br>Indra reads it again"]
  tilt -- no --> dense{"Lines merged at Indra's detector size:<br>at 1,536 px it finds 1.5 times as many?"}
  turn --> dense
  dense -- yes --> denseread["Indra reads the page again with its<br>detector at 1,536 px, and every step<br>below uses that size"]
  dense -- no --> small{"Indra's median line height<br>below 10 px?"}
  denseread --> small
  small -- yes --> twice["The page at 2x size: Indra reads it,<br>then Paddle's pipeline as below.<br>A scanned PDF page: Indra alone at 2x"]
  small -- no --> route{"No line with $, no table in Indra's layout, and<br>fewer than 30% of lines below confidence 0.97?<br>Or a script Paddle cannot read?"}
  route -- yes --> indraout["Indra's reading"]
  route -- no --> paddle["Paddle document pipeline: orientation (not on a<br>page that was turned upright above), layout,<br>tables, formulas, with Indra's lines<br>and its readings at confidence 0.90 or more"]
  twice --> fusion
  paddle --> fusion["Fusion rules: block rules, Paddle's unsure lines<br>back to Indra, word breaks, inline math,<br>math variables and tokens"]
  big & quick & indraout --> repairs["Text repairs: spacing, zeros,<br>LaTeX commands, the less-than sign"]
  fusion --> sparse{"A text block whose lines cover<br>45% of its height or less?"}
  sparse -- yes --> reread["Indra reads the block's crop. Its reading replaces<br>the block's lines when it has two sure lines<br>and twice the letters"]
  sparse -- no --> repairs
  reread --> repairs
  pdftext --> md["Markdown"]
  repairs --> md
```

### Text lines

Paddle's page orientation classifier turns a page given sideways upright, and Indra reads it. A bent photo is flattened by the same rule as in a document read, and Indra reads it again. Paddle's recognizer then reads the lines that Indra is not sure of, at Indra's boxes, and Indra's word breaks go into Paddle's reading. Each line box goes back through the flattening and the turn, so it is on the image as given.

```mermaid
flowchart TD
  input["Image or PDF page"] --> kind{"Image or PDF page?"}
  kind -- PDF page --> pdf["Indra reads the page: its text layer<br>when that passes the checks, else OCR"]
  kind -- image --> orient["Paddle's orientation classifier:<br>a page given sideways is turned upright"]
  orient --> indra["Indra reads the page:<br>tilt, lines with confidence"]
  indra --> bent{"Bent more than 2 degrees, measured upright<br>(a landscape page turned to portrait)?"}
  bent -- yes --> flat["ArbDR flattens the page, Indra reads it again.<br>A landscape page stays flattened only when<br>Indra is much surer of it"]
  bent -- no --> reread
  flat --> reread["Paddle reads again the lines Indra read<br>below confidence 0.90, with Indra's word breaks"]
  reread --> back["Each box mapped back through<br>the flattening and the turns"]
  pdf --> lines["Lines: text, box, confidence"]
  back --> lines
```

## License

Apache-2.0 for the code in this repository. The model weights have their own licenses, see the warning above.
