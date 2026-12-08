# snow-ocr

snow-ocr reads images and PDF files and writes each page as Markdown. It uses two OCR engines together: `ppu-paddle-ocr` and `ppu-indra-ocr`. For each stage of the reading, snow-ocr uses the model that measured best for that stage (see the stage table below).

The Indra models have their own license from Datalab. Read `node_modules/ppu-indra-ocr/LICENSE-STATUS.md` before you use them.

## Requirements

- Node.js 22 or later, or Bun 1.4 or later.
- About 2.7 GB of memory for each document worker and 2 GB for each quick worker.
- Internet access the first time. The engines download their models into `~/.cache`.

## Install

```sh
npm install snow-ocr
```

With Bun, run `bun add snow-ocr`. Bun does not run the install script of `onnxruntime-node`. On Linux x64 with an NVIDIA GPU, that script gets the CUDA provider. To get it with Bun, run `bun pm trust onnxruntime-node`.

## Read files from the command line

1. To read one image, run `npx snow-ocr page.jpg`.
2. To read a PDF file, run `npx snow-ocr report.pdf`.
3. To write one file for each input, add `--out results/`.
4. To get boxes and blocks, add `--json`.
5. To read faster with less accuracy, add `--quick`.

The command writes the pages to standard output. It writes status and errors to standard error. The exit code is 1 when one or more files fail.

## Read files from code

`SnowOcr` starts a pool of worker processes. The pool size comes from the CPU cores and the memory.

```ts
import { SnowOcr } from "snow-ocr";

const ocr = SnowOcr.create();
const pages = await ocr.read("scan.pdf");
console.log(pages.map((p) => p.markdown).join("\n\n"));
await ocr.close();
```

`read` accepts a file path, a `Uint8Array` or an `ArrayBuffer`. An image gives one page. A PDF gives one page for each PDF page. Each `Page` has `markdown`, `blocks` in reading order, `source`, `rotation`, `width`, `height` and `timings`.

`SnowOcr.create()` has four options. All of them are optional.

| Option | Default | Effect |
|---|---|---|
| `mode` | `"document"` | `"quick"` uses Indra only |
| `workers` | from CPU cores and memory | Number of worker processes |
| `gpu` | `true` | `false` keeps all inference on the CPU |
| `onNotice` | none | Receives a message when a GPU provider falls back to the CPU |

`SnowOcrService` loads the engines in the calling process and reads one file at a time. Use it when your program runs its own processes, for example one reader in each worker of a job queue.

```ts
import { SnowOcrService } from "snow-ocr";

const reader = new SnowOcrService({ threads: 2 });
await reader.initialize();
const pages = await reader.read("page.png");
await reader.destroy();
```

`SnowOcrService` takes `mode`, `gpu` and `onNotice` as above, and `threads`: the ONNX threads for each model. The default is the value for one worker, 4 threads at most. Two calls to `read` at the same time run one after the other.

## How snow-ocr reads a page

```
image or PDF
  PDF page with a text layer that passes the checks -> PDF text, no OCR
  other page:
    Indra median line height < 10 px -> Indra on the page at 2x size
    other page:
      Indra: whole page first (tilt, lines with confidence, inline math)
      tilt of 1 degree or more -> page turned back, Indra reads it again
      Indra's detector: median bow of long lines > 0.04 (8 lines or more)
        -> page is curled
      not curled, no line with $ and fewer than 30% of lines below confidence 0.97
        -> Indra's reading (about a third of the pages)
      Paddle document pipeline: page orientation, unwarp (curled pages
        only), layout, tables, formulas
        text lines found by Indra's detector
        lines Indra read with confidence >= 0.90 keep Indra's reading;
          Paddle's recognizer reads the rest
        inline formulas in a line Indra read with math skip pix2text-mfr
      -> block rules -> word breaks -> inline math -> math variables
      -> Markdown
quick mode: Indra only (also with the 2x rule)
```

| Stage | Model | Why |
|---|---|---|
| Page route | Indra's line confidence and `$` signs | On the original pages: 34 of 86 pages skip Paddle, at -0.0007 against Paddle on every page and about 10% more pages per minute. On the previews: 0.9621 against 0.9624, 17.5% more pages per minute |
| Page orientation | PP-LCNet_x1_0_doc_ori (Paddle) | 99.4% correct on 344 turned pages; Indra 91.9% |
| Page tilt | Indra's measurement; Paddle's deskew off | Paddle's deskew measured a 15-degree newspaper page as -45 and read nothing; with Indra's, pages turned 15 degrees scored 0.9527 instead of 0.8829 |
| Unwarp | UVDoc (Paddle), only on pages whose text lines bow | Synthetic photos 0.6762 to 0.7277; flat, perspective and 15-degree pages unchanged (within 0.0002). Unwarp on every page: photos 0.8207, but flat pages 0.9388 |
| Line orientation | none | The score was the same or better without it |
| Layout and reading order | PP-DocLayoutV3 (Paddle), int8 convolutions in the backbone and early encoder | Measured on the previews: PP-DocLayoutV4 (ppu-paddle-ocr 6.9.0): -0.38 points, lower on both halves, 134 MB; the int8 copy: 0.9628 against 0.9621, 0.9520 against 0.9533 on pages tilted 15 degrees, 6% more pages per minute |
| Text line detection | Indra detector | +0.26 F1 points against Paddle's detector, on both halves of the test pages |
| Text line recognition | Indra when its confidence is 0.90 or more, else PP-OCRv6 small (Paddle) | On the original pages: 0.9591 against 0.9575 at 0.97, higher on both halves. On the previews: Paddle alone 0.9609, Indra alone -1.3 points, v6 tiny -0.6 |
| Inline math | Indra math reader | Edit distance 0.29 against 0.59 for pix2text-mfr (1,116 formulas) |
| Display formulas | pix2text-mfr, int8 with a decoder cache | Edit distance 0.175 against 0.177 for ppu-paddle-ocr's decoding, at 320 instead of 4,838 CPU ms per formula; Indra 0.49 |
| Tables | SLANet_plus (Paddle) | TEDS 0.680; the accurate mode 0.688 needs 497 MB more; Indra 0.661 |

- Block rules: Text inside a figure stays out of the Markdown, unless the figure covers 40% or more of the page. A display formula that no math reader can read also stays out. The text stays in `blocks`.
- Word breaks: When Indra reads the same letters and digits as Paddle in a line, Indra's word breaks replace Paddle's word breaks. When the letters of one line occur one time in the other line, Indra's breaks replace Paddle's breaks in the shared part, and Paddle keeps its letters. On the original pages this rule added 0.15 points (0.30 on one half, 0 on the other).
- Inline math: On a page with two or more formulas, a line that Indra reads with inline math gets the Indra reading. snow-ocr does not use an Indra reading that keeps a `$` sign in its text.
- Math variables: On a page with two or more formulas, a single lowercase letter (not "a") or a form such as `f(x)` becomes inline math.
- Spacing: The Markdown has no spaces between two Chinese or Japanese characters, or between one of them and a digit.
- Zeros: In a number, the letter o becomes 0 ("£100,o0o" becomes "£100,000"). Indra reads some zeros of The Economist's font as the letter o.
- LaTeX outside math: A LaTeX command in text, such as `\lambda` or `\leq`, becomes inline math. Without this, the scorer counts "lambda" as a word. On the original files, the zero rule and this rule together increased F1 from 0.9606 to 0.9608 on 15 pages, and decreased no page.
- A `<` in text becomes `&lt;`, so that a renderer or the scorer does not read it as the start of an HTML tag. Pages that only Indra reads (quick mode, tiny print and the pages that the page route gives to Indra) get this rule, the spacing rule, the zero rule and the LaTeX rule too.

## Devices and workers

snow-ocr examines the machine when you call `SnowOcr.create()` or `initialize()`.

- On Linux x64 with an NVIDIA GPU and the ONNX Runtime CUDA provider, two models run on the GPU: the layout model and the unwarp model. Their input size does not change from page to page. All other models stay on the CPU. The formula encoder also has a fixed input size, but on CUDA it read formulas less accurately and more slowly (edit distance 0.1761 against 0.1707 on 315 formulas, 358 against 317 ms each), so it stays on the CPU. With all models on CUDA, an RTX 3050 laptop read 6.4 pages per minute against 10.2 on the CPU, because text lines have many sizes. With the layout and unwarp models on CUDA, the same laptop in WSL2 (2 workers x 4 threads, the original files) read 38.5 and 38.0 pages per minute, against 35.5 and 35.4 on the CPU. That is 7.8% more on the mean. On the GPU, the Markdown of 32 of 86 pages changed, and on some pages a layout region moved. Before the zero and LaTeX rules, the F1 was 0.9608 on the GPU against 0.9606 on the CPU. The pool gives the GPU to as many workers as the GPU memory permits, at 1.6 GB for each worker (two workers used 2.4 GB together). The other workers use only the CPU. Each `SnowOcrService` takes the GPU as if it were the only process. If you run more than one `SnowOcrService` process, set `gpu: false` on the processes that must not use the GPU.
- On Linux ARM64, macOS and Windows, the engines use the CPU. ONNX Runtime has no CUDA provider for Linux ARM64. On Windows, DirectML hung inside the graphics driver on two models. On macOS, CoreML made every engine slower on an Apple M1.

The pool starts a worker process only when a file waits. It does not start more workers than the CPU cores and memory permit. Each worker gets an equal part of the CPU threads, and 4 threads at most. On an Apple M1, one worker with 8 threads used 2.2 times the CPU of one with 4 threads, and it was slower. Idle ONNX threads wait without spinning, which cut the CPU of a 4-thread worker by 24% at the same speed. A worker stops after 30 seconds without work. When a worker crashes, the pool sends the file to a new worker one time. A page that takes more than 300 seconds stops its worker, and that file fails. When three workers in a row stop before they are ready, the waiting files fail.

The pool size sets a balance between throughput and the time for one file. A machine with many cores gets many workers with two threads each. One file then uses only two threads. On the Apple M1 (8 GB), two workers with four threads each also gave the most pages per minute: 26.3 on 43 pages, against 23.2 for three workers with two threads and 12.6 for eight workers with one thread. The M1 has four fast cores, and more workers made macOS compress memory.

## Measured results

These results come from the 86 pages of the Benchmars OCR set (English OmniDocBench pages). snow-ocr read the original page files from OmniDocBench, 1,100 to 5,000 px wide, because the benchmark reads these files. The score is word F1 from `bench/benchmars-score.ts`, a copy of the Benchmars scorer. On the original files, the plain Paddle and Indra engines give their published scores on all 85 scored pages, within 0.002 for each page. The test machine is a Windows laptop with an Intel i5-11400H (6 cores, 16 GB), on the CPU.

| Pipeline | Word F1 | Even half | Odd half | Median s per page, one at a time | Pages per minute, pool |
|---|---|---|---|---|---|
| snow-ocr document mode | 0.9608 | 0.9552 | 0.9662 | 2.1 (4 threads) | 47.4 and 47.6 (5 workers x 2 threads) |
| snow-ocr quick mode | 0.8971 | | | | not measured on the original files |
| Unlimited-OCR-2, SGLang (published, NVIDIA GB10) | 0.9573 | 0.9621 | 0.9526 | 9.4 | 29.1 (32 requests at a time) |
| Unlimited-OCR-2, Transformers (published, NVIDIA GB10) | 0.9440 | | | 44.1 | not published |
| Best single ppu engine (published) | 0.8981 | | | 12.5 | 16.8 |

snow-ocr is 0.35 points above SGLang and 1.68 points above Transformers. On the even half of the pages, snow-ocr is 0.69 points below SGLang. On the odd half, it is 1.36 points above. The rules of the last tuning round come from the same 86 pages. Benchmars scores these same pages, so the tuning applies to the benchmark, but a different set of pages can give a different result.

Benchmars marks a page as failed when the page takes more than 10 times the median time of the engine. On one page at a time with the default 4 threads, the slowest page of snow-ocr took 7.15 times the median. With 2 threads it took 8.4 times, and with 12 threads 5.15 times. No page failed.

The Benchmars machine has 20 CPU cores. The laptop has 6. The pool times are from the laptop, so do not compare them directly with the SGLang time.

On the 1,000 px preview files that the Benchmars site shows, snow-ocr scored 0.9628. On the original files, the same code scored 0.9575. `bench/RESULTS.md` gives the score of each step and the files that each score used.

## Limits

- One PDF file goes to one worker. Separate files go to separate workers.
- A PDF page whose text layer fails Paddle's checks is read by Paddle's full recognizer, without the page route or Indra's line readings, because Paddle has already read it during the check. A PDF page without a text layer gets the same reading as an image.
- snow-ocr uses three parts of `ppu-paddle-ocr` 6.9.0 that are not documented interfaces: the session factory `_createSession` (to put models on the GPU), the formula service (for the int8 decoder), and an extra field in the PDF reader. package.json pins that version. The integration test `src/read/pdf.integration.test.ts` fails if one of them changes.
- We tested the GPU code with Bun in WSL2 (Ubuntu 24.04) on an RTX 3050 laptop GPU with 4 GB. We did not test it with Node.js. We tested the CPU code with Node.js 25 and Bun on macOS, and with Bun 1.4.5 on Windows 11 and in WSL2.
- Paddle unwarps a page only when its text lines bow (29 of 86 synthetic photos). Synthetic photos score 0.728 against 0.962 for flat pages. Unwarping every page gives photos 0.821 and costs flat pages 2.3 points. The bow threshold of 0.04 comes from synthetic curl and has no test on real phone photos. The most bent perspective page measured 0.040.
- On 1 of 86 synthetic photos, Paddle's orientation classifier turned the page a quarter turn, and the page read as nothing.
- The thresholds (10 px, 40%, two formulas, confidence 0.90), the inline-math rule and the choice of detector come from the same 86 pages that give the results.

## Benchmark scripts

The scripts read the preview files in `bench/data/img`. Add `IMG=data/img-orig` to read the original files from `bench/data/img-orig`.

| Command | Purpose |
|---|---|
| `bun run check-scorer` | Compares the scorer copy with the published scores |
| `bun bench/run-engine.ts <engine>` | Saves the result of one engine for each page in `bench/cache/` |
| `bun run bench:fusion` | Scores the fusion code on the saved results |
| `bun run bench:sdk [document\|quick]` | Reads all pages through the public interface |
| `bun bench/run-service.ts [document\|quick]` | Reads all pages in one process, one page at a time, as Benchmars measures page time, and checks the 10 times median limit |
| `bun bench/compare-md.ts <folder A> <folder B>` | Compares two runs page by page, with both halves and SGLang's page scores |
| `bun bench/dump-lines.ts` | Saves the blocks, lines and Indra's lines of each page in `bench/out/lines/`, for rules that you test without reading the pages again |
