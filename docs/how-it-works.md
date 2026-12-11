# How snow-ocr reads a page

snow-ocr uses two OCR engines together: `ppu-paddle-ocr` and `ppu-indra-ocr`. For each stage, it uses the model that measured best for that stage. The measurements are in [bench/RESULTS.md](../bench/RESULTS.md).

## Flow

```
image or PDF
  PDF page with a text layer that passes the checks -> PDF text, no OCR
  other page:
    Indra: whole page first (turn, tilt, lines with confidence, inline math)
    Indra reads the page as lying a quarter turn -> the page is turned
      upright and Indra reads it again; when Indra then reads it as upright,
      Paddle's pipeline below runs without its page orientation step
    Indra reads the page as upright, with 10 lines or fewer, and the page
      turned a quarter shows 6 or more text lines, at least twice the
      upright page's -> the page is turned a quarter, and Indra reads it
      again (print set sideways)
    every page:
      ArbDR stages 1 and 2 (a landscape page turned to portrait); bend > 2 degrees
        -> ArbDR flattens the page, Indra reads it again
        (a landscape page is turned back, and kept flattened only when
        Indra's unsure share falls to 0.3 of the original or less)
    tilt of 1 degree or more -> page turned back, Indra reads it again
    Indra's lines overlap, and its detector at 1,536 px (not 1,024) finds
      1.5 times as many lines, about 1.5 times as tall -> Indra reads the
      page again, and every step below uses the 1,536 px detector
    Indra median line height < 10 px -> the page drawn at 2x size, Indra
      reads it again, and the Paddle pipeline below reads the 2x page
      (boxes are scaled back)
    other page: no line with $, no table in Indra's layout and fewer than
      30% of lines below confidence 0.97, or most letters in a script that
      Paddle's recognizer cannot read -> Indra's reading
      Paddle document pipeline: page orientation, layout, tables, formulas
        text lines found by Indra's detector
        lines Indra read with confidence >= 0.90 keep Indra's reading;
          Paddle's recognizer reads the rest
        inline formulas in a line Indra read with math skip pix2text-mfr
      -> block rules -> a line Paddle re-read below confidence 0.90 takes
         Indra's reading -> word breaks -> inline math -> math variables
      -> on a page with 8 or more formulas: lone capitals, tuples, joined
         variables and compared numbers are math
      -> a text block whose lines cover 45% of its height or less: Indra
         reads the block's crop; that reading replaces the block's lines
         when it has two sure lines and twice the letters and digits
      -> Markdown; a table's dollar signs do not pair with signs outside it
quick mode: Indra only; sideways print: the page turned a quarter; merged lines: the 1,536 px detector; print under 10 px: Indra on the page at 2x size
```

## Stages

| Stage | Model | Why |
|---|---|---|
| Page route | Indra's line confidence, `$` signs, its layout's tables, and the script of the page | On the original pages, with the confidence and `$` rules: 34 of 86 pages skip Paddle, at -0.0007 against Paddle on every page and about 10% more pages per minute. On the previews: 0.9621 against 0.9624, 17.5% more pages per minute. Indra's layout labels charts as tables and prints their numbers, so a page with a table goes to Paddle: +2.11 page-points on DocParsingBench and +0.84 on the held-out pages, for 6% to 16% more page time. A page in a script Paddle's recognizer has no letters for stays with Indra |
| Page orientation | Indra for a quarter turn it finds; PP-LCNet_x1_0_doc_ori (Paddle) for every other page | On 344 turned pages Paddle's classifier was right on 99.4% and Indra on 91.9%; 25 of Indra's 28 errors were turned pages it called upright. On a sideways table with an upright page header the classifier was wrong both ways (the page given sideways: upright; given upright: sideways), and Indra was right. So a quarter turn that Indra finds is applied and checked by a second Indra reading, and the classifier decides the rest |
| Page tilt | Indra's measurement; Paddle's deskew off | Paddle's deskew measured a 15-degree newspaper page as -45 and read nothing; with Indra's, pages turned 15 degrees scored 0.9527 instead of 0.8829 |
| Flattening photos | ArbDR fast mode (L-Net, C-Net, one F-Net step) through ppu-paddle-ocr, only on bent photos; a page Indra finds turned a quarter is measured upright, and a landscape page is turned to portrait and kept flattened only when Indra's unsure share falls to 0.3 of the original or less | 130 DocUNet photos 0.5395 to 0.8547 against the flat scans' reading (0.8376 before landscape photos were flattened); UVDoc on every photo 0.7794. The 126 portrait DocUNet photos turned a quarter: 0.4542 to 0.8358. No page of the 86 Benchmars pages is flattened, and one of the 175 held-out pages (a landscape slide, 0.978 to 0.983 in the offline test); flattening every page cost the 86 pages 1.2 points |
| Line orientation | none | The score was the same or better without it |
| Layout and reading order | PP-DocLayoutV3 (Paddle), int8 convolutions in the backbone and early encoder | Measured on the previews: PP-DocLayoutV4 (ppu-paddle-ocr 6.9.0): -0.38 points, lower on both halves, 134 MB; the int8 copy: 0.9628 against 0.9621, 0.9520 against 0.9533 on pages tilted 15 degrees, 6% more pages per minute |
| Text line detection | Indra detector | +0.26 F1 points against Paddle's detector, on both halves of the test pages |
| Lines the detector missed | Indra again, on the crop of a text block whose lines cover 45% of its height or less | The detector reads the whole page at a long side of 1,024 px, and in a block's crop the same lines are larger. A ParseBench scan lost six of a paragraph's seven tilted lines (0.344) and reads them now (0.776). The second reading is taken only with two sure lines and twice the letters: of 853 pages that go through Paddle, 43 have such a block, 2 take the reading (+0.48 page-points), and none reads worse. The step is about 0.3% of those pages' time |
| Text line recognition | Indra when its confidence is 0.90 or more, else PP-OCRv6 small (Paddle) | On the original pages: 0.9591 against 0.9575 at 0.97, higher on both halves. On the previews: Paddle alone 0.9609, Indra alone -1.3 points, v6 tiny -0.6 |
| Inline math | Indra math reader | Edit distance 0.29 against 0.59 for pix2text-mfr (1,116 formulas) |
| Display formulas | pix2text-mfr, int8 with a decoder cache (ppu-paddle-ocr's default since 6.10.0) | Edit distance 0.175 against 0.177 for the fp32 decoder without a cache, at 320 instead of 4,838 CPU ms per formula; Indra 0.49 |
| Tables | SLANet_plus (Paddle) | TEDS 0.680; the accurate mode 0.688 needs 497 MB more; Indra 0.661 |

## Rules after fusion

- Block rules: Text inside a figure stays out of the Markdown, unless the figure covers 40% or more of the page. A display formula that no math reader can read also stays out. The text stays in `blocks`.
- Word breaks: When Indra reads the same letters and digits as Paddle in a line, Indra's word breaks replace Paddle's word breaks. When the letters of one line occur one time in the other line, Indra's breaks replace Paddle's breaks in the shared part, and Paddle keeps its letters. On the original pages this rule added 0.15 points (0.30 on one half, 0 on the other).
- Inline math: On a page with two or more formulas, a line that Indra reads with inline math gets the Indra reading. snow-ocr does not use an Indra reading that keeps a `$` sign in its text.
- Math variables: On a page with two or more formulas, a single lowercase letter (not "a") or a form such as `f(x)` becomes inline math.
- Spacing: The Markdown has no spaces between two Chinese or Japanese characters, or between one of them and a digit.
- Zeros: In a number, the letter o becomes 0 ("£100,o0o" becomes "£100,000"). Indra reads some zeros of The Economist's font as the letter o.
- LaTeX outside math: A LaTeX command in text, such as `\lambda` or `\leq`, becomes inline math. Without this, the scorer counts "lambda" as a word. On the original files, the zero rule and this rule together increased F1 from 0.9606 to 0.9608 on 15 pages, and decreased no page.
- A `<` in text becomes `&lt;`, so that a renderer or the scorer does not read it as the start of an HTML tag. Pages that only Indra reads (quick mode, and the pages that the page route gives to Indra) get this rule, the spacing rule, the zero rule and the LaTeX rule too.

## Devices and workers

snow-ocr examines the machine when you call `SnowOcr.create()` or `initialize()`.

GPU:

- Only Linux x64 with an NVIDIA GPU and ONNX Runtime's CUDA provider library uses the GPU. The npm install script downloads that library (with Bun, after `bun pm trust onnxruntime-node`). The Linux x64 binary downloads it on its first run when it finds an NVIDIA GPU. The `:cuda` image contains it. The CPU image does not, so it uses the CPU.
- Four models run on the GPU: the layout model and ArbDR's three stages. Their input size does not change from page to page. All other models stay on the CPU.
- With all models on CUDA, an RTX 3050 laptop read 6.4 pages per minute against 10.2 on the CPU, because text lines have many sizes.
- With the layout and UVDoc unwarp models on CUDA (before ArbDR replaced UVDoc), the same laptop (WSL2, 2 workers x 4 threads) read 38.5 and 38.0 pages per minute against 35.5 and 35.4 on the CPU: 7.8% more.
- The formula encoder also has a fixed input size, but on CUDA it read formulas less accurately and more slowly (edit distance 0.1761 against 0.1707 on 315 formulas, 358 against 317 ms each). It stays on the CPU.
- On the GPU, the Markdown of 32 of 86 pages changed and some layout regions moved. The F1 stayed the same (0.9608 against 0.9606, before the zero and LaTeX rules).
- The pool gives the GPU to as many workers as the GPU memory permits, at 1.6 GB for each worker. Two workers used 3.1 GB together with the layout model and ArbDR. The other workers use only the CPU.
- With ArbDR on CUDA, two workers in WSL2 read the 86 Benchmars pages at 0.9610 (0.9608 on the CPU) and the 130 DocUNet photos at 0.8390 (0.8373 on the CPU), with no fallback to the CPU.
- Each `SnowOcrService` takes the GPU as if it were the only process. If you run more than one, set `gpu: false` on the ones that must not use the GPU.
- Linux ARM64 uses the GPU of an NVIDIA GB10 after `snow-ocr install-cuda`, because onnxruntime-node's ARM64 build has no CUDA. The command installs a build with CUDA from `.github/workflows/onnxruntime-arm64-cuda.yml`. macOS and Windows use the CPU. On Windows, DirectML hung inside the graphics driver on two models. On macOS, CoreML made every engine slower on an Apple M1.

Workers:

- The pool starts a worker process only when a file waits, and stops it after 30 seconds without work.
- A PDF is shared between the workers: the pool counts its pages and gives each worker a run of pages (two runs for each worker), then puts the pages back in order. One failed run fails the file.
- Workers: the CPU cores divided by 2, or the memory minus 2 GB divided by 2.7 GB (2 GB in quick mode), whichever is smaller.
- Threads: the CPU cores divided by the workers, 4 at most. On an Apple M1, one worker with 8 threads used 2.2 times the CPU of one with 4 threads, and it was slower.
- Idle ONNX threads wait without spinning. This cut the CPU of a 4-thread worker by 24% at the same speed.
- When a worker crashes, the pool sends the file to a new worker one time. A page that takes more than 300 seconds stops its worker, and that file fails. When three workers in a row stop before they are ready, the waiting files fail.
- On the Apple M1 (8 GB), two workers with four threads gave the most pages per minute: 26.3 on 43 pages, against 23.2 for three workers with two threads and 12.6 for eight workers with one thread.
