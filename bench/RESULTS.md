# Fusion results on the Benchmars OCR set

Scores are word F1 from `bench/benchmars-score.ts`, a replica of the
Benchmars scorer fitted to its per-page numbers. Sections before "replica
scorer fixed" used an older replica that rated the ppu engines 0.02 to 0.76
points high; their projections are superseded by that section.

Engine outputs are cached by `bench/run-engine.ts` on an Apple M1 (8 GB,
Bun 1.4.2, onnxruntime-node 1.31.1). The benchmark ran on an NVIDIA GB10,
so local text differs slightly from the published text.

Run: `bun bench/fuse-experiment.ts` (add `SPLIT=even` or `SPLIT=odd` for the
two halves, `GAPS=n` for the pages with the largest gap).

## 2026-12-04, 85 scored pages

| Pipeline | F1 | Recall | Precision |
|---|---|---|---|
| Paddle Document (v6 small), as is | 0.9059 | 0.9552 | 0.8802 |
| + block rules (drop unread display formulas, chart text, figure text that is not prose) | 0.9332 | 0.9552 | 0.9207 |
| + line vote against Indra and OCRia | 0.9362 | 0.9560 | 0.9255 |
| + math variables marked as LaTeX on formula pages | 0.9402 | 0.9557 | 0.9329 |
| + block arbitration (a region's reading replaced when two other engines agree better) | 0.9430 | 0.9603 | 0.9344 |
| figure rule changed: keep figure text only when the figure covers 40% of the page (`FIG=area40`) | 0.9452 | 0.9601 | 0.9383 |
| + tiny print: median Indra line under 10 px, page read by Indra at 2x (`TINY=page`) | 0.9534 | 0.9685 | 0.9435 |
| Unlimited-OCR-2, Transformers (published) | 0.9440 | | |
| Unlimited-OCR-2, SGLang (published) | 0.9573 | | |

The first three steps were designed on the first 57 pages to finish; the
other 28 pages acted as a held-out set and were harder (most of the gap to
SGLang sat there). Halves for the final pipeline: 0.9450 on even pages
(SGLang 0.9621) and 0.9616 on odd pages (SGLang 0.9527). Every step gains on
both halves. The final pipeline is what `src/` implements; `bun bench/score-fusion.ts`
reproduces 0.9534 from the cache with the SDK's own code.

## Ceilings measured from the published outputs

- Best whole-page output of the nine published ppu runs, picked per page with
  the answer known: 0.9398. Choosing between engine outputs per page cannot win.
- Union of Indra and Paddle Document small words with every wrong word
  removed: 0.9853. Recall is not the limit; precision is.

## Largest remaining losses

- Dense newspaper pages: the Globe and Mail page (recall 0.78, SGLang 0.97).
- Math pages: variables and expressions inside prose that the reference
  marks as math (Putnam pages, precision 0.81 to 0.92 against 0.95 to 0.98).
- Currency signs: the scorer pairs `$` as math in reference and output alike,
  so prices delete prose between them (Boston Globe: 163 signs). Not fixed.

## 2026-12-04, end to end through the SDK (`bun bench/run-sdk.ts`)

Apple M1, 8 GB, CPU only. Every page goes through the worker pool, as a
caller's file would.

| Mode | Workers x threads | Word F1 | Recall | Precision | Median page | Slowest / median | Pages per min | Peak memory (all processes) |
|---|---|---|---|---|---|---|---|---|
| document | 2 x 4 | 0.9534 | 0.9685 | 0.9435 | 21.2 s | 7.7 | 3.31 | 2663 MiB |
| document | 1 x 8 | 0.9513 | 0.9654 | 0.9438 | 18.5 s | 7.6 | 1.97 | 1755 MiB |
| quick | 3 x 2 | 0.8972 | 0.9239 | 0.8848 | 1.3 s | 10.2 | 90.0 | 2802 MiB |

The 1 x 8 run was made before a fix to the 2x upscale (a canvas drawn onto a
canvas was scaled without smoothing); that cost 0.17 F1 on the Washington
Post page and explains its lower score. Page times are measured inside a
busy pool, so they are longer than single-page latency.

Against the published Unlimited-OCR-2 scores (0.9440 Transformers, 0.9573
SGLang): document mode is 0.94 points above Transformers and 0.39 points
below SGLang under the replica scorer. The replica rates ppu-style output up
to 0.76 points higher than the site, so the lead over Transformers is not
established, and SGLang is not beaten.

## 2026-12-04, after review fixes

Region arbitration may no longer replace a region with an empty reading (it
had emptied 5 regions, deleting 7 noise words). Score from the cache with the
current code: 0.9533 (even half 0.9449, odd half 0.9614).

Projected site score: the replica rates Paddle's published output 0.26 points
higher than the site (0.8982 against 0.8956), and the local Paddle run scores
0.77 points more than its published output (0.9059 against 0.8982). If both
offsets carry over, 0.9533 becomes about 0.943, below both Unlimited-OCR-2
entries.

## 2026-12-04, second round (cache, `bun bench/score-fusion.ts`)

| Change | F1 | Recall | Precision | Even half | Odd half |
|---|---|---|---|---|---|
| Before this round | 0.9533 | 0.9685 | 0.9432 | 0.9449 | 0.9614 |
| + inline math: on a formula page, a line takes Indra's reading when Indra marks inline math | 0.9577 | 0.9676 | 0.9522 | 0.9510 | 0.9643 |
| + no spaces inside Chinese text (between CJK characters, CJK punctuation and digits) | 0.9580 | 0.9677 | 0.9528 | 0.9510 | 0.9650 |
| Unlimited-OCR-2, SGLang (published) | 0.9573 | | | 0.9621 | 0.9527 |

Exam papers went from 0.9306 to 0.9615 (SGLang 0.9680). The inline-math rule
refuses an Indra reading that keeps a `$` in its text: without that guard the
rule scored 0.9298, because one unpaired `$` makes the scorer drop all the
prose up to the next `$` (four Putnam pages fell by 0.36 to 0.81).

Tried and not kept:

| Change | F1 |
|---|---|
| Inline-math rule on every page, not only formula pages | 0.9576 |
| Region arbitration with LaTeX removed from the readings | 0.9572 |
| Insert Indra lines where Paddle read nothing inside a text block | 0.9568 to 0.9571 |
| Drop blocks of role `other` | 0.9510 |
| Drop footnotes | 0.9553 |

The end-to-end SDK run was not repeated for this round; the two changes are
pure functions of the same engine outputs, and the earlier run matched the
cache score to 0.0001.

## 2026-12-04, replica scorer fixed

The site strips anything from a `<` to the next `>` as a tag, after math and
across lines; the replica had stripped only real tags. With the fix the
replica matches 932 of 933 published (engine, page) scores within 0.005
(mean absolute error 0.00007, was 0.0039) and every engine's published mean
within 0.0002. The old "replica rates ppu engines 0.02 to 0.76 points high"
offset was this rule. The one page left is Indra on the 2009 Putnam
solutions page 3 (replica 0.928, site 0.420); its cause is unknown.

Re-scored with the fixed replica, the fusion is unchanged: 0.9580 (even
0.9510, odd 0.9650). Local engine runs against their published text, both
under the fixed replica: Paddle Document small 0.9032 against 0.8956 (+0.76),
Indra 0.8875 against 0.8912 (-0.37). The published Paddle text differs from
the local run on all 85 pages with the same package version (6.8.0, CPU);
the cause is unknown.

Projected site score, in points: if Paddle's run offset carries over in
full, 95.80 - 0.76 = 95.04; if no offset carries over, 95.80. Transformers is
94.40 and SGLang 95.73, so the projection is above Transformers in both
cases and below SGLang in the first.

## 2026-12-05, OCRia removed

Ablation on the cache, each part removed from the full pipeline (F1, all /
even / odd):

| Removed | All | Even | Odd |
|---|---|---|---|
| nothing (Paddle + Indra + OCRia) | 0.9580 | 0.9510 | 0.9650 |
| region arbitration | 0.9576 | 0.9515 | 0.9636 |
| line vote | 0.9567 | 0.9510 | 0.9623 |
| arbitration and line vote | 0.9554 | 0.9507 | 0.9600 |
| inline math | 0.9507 | 0.9392 | 0.9620 |
| tiny-print rule | 0.9498 | | |
| OCRia | 0.9588 | 0.9538 | 0.9638 |

Without OCRia, region arbitration has no third reader to judge and can never
switch, and the line vote reduces to "Indra's word breaks when the characters
match" (`src/fusion/word-breaks.ts`). The code now does exactly that; the
cache score is 0.9588 (even 0.9538, odd 0.9638).

Cost of OCRia, `bun bench/profile-document.ts` (13 pages, one worker, 8
threads, Apple M1, three runs each, under background load from macOS
services):

| | Peak RSS (MiB) | OCRia ms per page | Page mean (ms) |
|---|---|---|---|
| with OCRia | 1913, 2440, 1917 | 549, 672, 599 | 10106, 12933, 11764 |
| without | 2184, 2283, 1879 | | 9802, 10259, 11948 |

OCRia took 5 to 6% of each page. Its memory cost is smaller than the spread
between runs of the same setup. The document worker budget was raised from
2500 to 2700 MiB because one run peaked at 2440 MiB.

Projected site score, in points: 95.88 - 0.76 = 95.12 if Paddle's run offset
carries over, 95.88 if not (SGLang 95.73).

## 2026-12-05, stage-by-stage study (in progress)

Goal: choose each stage (orientation, layout, detection, recognition, inline
math, display formulas, tables) on its own merits, not one engine per page.

### Cost of each stage

Paddle Document, v6-small, `bun bench/profile-paddle-stages.ts` (13 pages,
process CPU time, by switching one stage off at a time; the parts overlap):
(These ran one process with 8 ONNX threads, which costs about 2.2 times the
CPU of 4 threads on the M1; see "Threads per worker" below. The shares
between stages may still hold; the absolute figures do not.)

| Stage | CPU s per page |
|---|---|
| Whole pipeline | 105.0 (the site publishes 104.2) |
| Formulas (pix2text-mfr) | 62.8 |
| Orientation (page classifier about 0.1 s, the rest line orientation) | 29.1 (one run; not confirmed, see below) |
| Detection + recognition | 25.9 |
| Layout + assembly | 11.2 |
| Tables (SLANet_plus) | 2.0 |

Indra, its own timings on all 86 pages (wall ms): recognition 638 (math
included), orientation 135, detection 70, tables 32, reading order 19.

### Stages measured without word F1

- Page orientation (`bench/orientation-test.ts`, 86 pages x 4 turns): Paddle
  PP-LCNet_x1_0_doc_ori 99.4% correct at 101 CPU ms, Indra orient 91.9% at
  173 CPU ms (it says "upright" for 25 turned pages). Paddle's classifier wins.
- Inline math (`bench/inline-math-quality.py`, 1,116 reference formulas on 44
  pages, mean normalized edit distance, lower is better): Paddle (pix2text-mfr)
  0.590, Indra 0.534, fused output 0.286.
- Not measurable on this set: display-formula LaTeX (the references hold 26
  display formulas, all on one page), table structure (the site's table metric
  counts words only; Paddle 0.983, Indra 0.984), reading order (no fit of the
  site's `ned` came within 0.05).

### Seam

`bench/run-composed.ts` replaces Paddle's private `readDocumentText` to swap
the detector and recognizer while every other stage stays Paddle's. Check:
Paddle detector + recognizer through the seam reproduced the saved results on
13 of 13 pages, character for character. Box conversion between the engines
uses offsets measured on 5,369 matched lines (Paddle box 1.48 x Indra's
height; 0.27 above, 0.21 below, 0.40 / 0.41 at the sides). The README value
of 1.8 x cut descenders ("May" read "Mav") and cost 1.35 points on 29 pages.

### Formula reading off

| Pipeline | All | Even | Odd |
|---|---|---|---|
| Current (formulas on) | 0.9588 | 0.9538 | 0.9638 |
| Formulas off, as first run | 0.9292 | 0.9242 | 0.9341 |
| + layout's display formulas count toward a formula page | 0.9470 | 0.9377 | 0.9562 |
| + word breaks refuse Indra text with `$` | 0.9474 | 0.9386 | 0.9560 |
| + literal `<` written as `&lt;` | 0.9532 | 0.9503 | 0.9560 |

The last three are fixes in `src/`; on the current pipeline they leave the
score at 0.9588. Formulas off costs 0.56 points and saves about 60% of
Paddle's CPU, and loses display-formula LaTeX unless another reader supplies it.

Detector and recognizer candidates run with formulas off and are compared
with the formula-off base (0.9532).

### Detector and recognizer candidates (formulas off; base 0.9532 / 0.9503 / 0.9560)

| Candidate | All | Even | Odd |
|---|---|---|---|
| Paddle detection + Indra recognition | 0.9400 | 0.9442 | 0.9359 |
| Indra detection + Paddle recognition | **0.9558** | 0.9520 | 0.9596 |
| Indra detection + Indra recognition | 0.9488 | 0.9444 | 0.9530 |
| Line orientation off | **0.9538** | 0.9505 | 0.9569 |
| Paddle space recovery on | 0.9486 | 0.9431 | 0.9540 |
| PP-OCRv6 tiny (detection and recognition) | 0.9471 | 0.9414 | 0.9527 |

Wall times are not comparable between candidates: two other sessions and
macOS services loaded the machine (load average 14 to 26) and the load moved
over the hours of the runs. Cost is measured separately with CPU time.

### Display formulas (`bench/formula-test.ts`, OmniDocBench)

315 display formulas on 40 English pages that are not Benchmars pages, each
read from its annotated box; mean normalized edit distance of the LaTeX.

| Reader | NED | Empty readings | CPU per formula |
|---|---|---|---|
| Paddle pix2text-mfr | 0.177 | 25 | 25.5 s |
| Indra math | 0.489 | 0 | 0.49 s |

pix2text-mfr wins display formulas; Indra wins inline math (section above).

### Tables (`bench/run-tables.ts`, `bench/table-teds.py`, OmniDocBench)

54 reference tables on 40 English pages (not Benchmars pages). TEDS matches
each reference table to the reader's most similar table on the page;
unmatched reference tables score 0. CPU is the whole page read (formulas off).

| Reader | TEDS | TEDS-S | Tables output | CPU s per page |
|---|---|---|---|---|
| Paddle SLANet_plus | 0.680 | 0.831 | 51 | 44.1 |
| Paddle accurate (SLANeXt_wired + RT-DETR-L, +497 MB) | 0.688 | 0.840 | 51 | 52.0 |
| Indra table models | 0.661 | 0.779 | 75 | 4.5 |

SLANet_plus kept: accurate mode gains under one point for 497 MB more model.

### Result: the stage winners combined

`c-combo`: Indra's detector, Paddle's v6-small recognizer, no line
orientation; page orientation, layout, tables and formulas stay Paddle's.
This is what `src/` now runs (`src/engines/text-source.ts`); the src path
reproduced the bench run on 13 of 13 pages, character for character.

| Pipeline | All | Even | Odd |
|---|---|---|---|
| Before the stage study | 0.9588 | 0.9536 | 0.9638 |
| Stage winners combined | **0.9609** | 0.9540 | 0.9677 |
| Same, formulas off | 0.9561 | 0.9522 | 0.9599 |
| Same, formulas off, v6-medium recognizer | 0.9569 | 0.9575 | 0.9563 |
| Unlimited-OCR-2, SGLang (published) | 0.9573 | 0.9621 | 0.9527 |

v6-medium: the halves disagree (+0.53, -0.36), so no clear gain at about 3x
the recognizer cost; v6-small kept.

CPU per page, Paddle part plus Indra's detection (`bun bench/profile-paddle-stages.ts
full shipped`, two runs, 13 pages): before 75.9 and 92.8 s, after 82.3 and
87.0 s. Repeats of one setup differ by more than the setups do, so no saving
is shown. The earlier 29 s figure for line orientation came from one run
under load and is withdrawn.

## 2026-12-05, ppu-paddle-ocr 6.9.0 and PP-DocLayoutV4

6.9.0 adds PP-DocLayoutV4 as an opt-in layout model; V3 stays its default.
With V3, 6.9.0 runs the same code path as 6.8.0 (the release changes only
the V4 decoder and the REST server). `bun bench/run-composed.ts c-combo-v4`:
the shipped configuration with V4 (134 MB, bench/data/models) as the layout.

| Layout | All | Even | Odd |
|---|---|---|---|
| PP-DocLayoutV3 (shipped) | **0.9609** | 0.9540 | 0.9677 |
| PP-DocLayoutV4 | 0.9571 | 0.9515 | 0.9625 |

Five pages gain more than 0.01 and five lose more than 0.01. Three pages
carry the loss (-0.45 points of the -0.38):

- WSJ newspaper, -0.186: V4 drops one headline token, `\$13B`. The page then
  has an odd number of `$`, and the scorer deletes the text between each pair
  of `$` (escaped or not), so different spans vanish. A scorer effect.
- page-b2cc5729, -0.111: V4 reads ten display formulas that V3 left as one
  unread text block of garbled characters. The reference omits those
  equations, so the correct LaTeX counts as extra words. V4 is better here.
- Textbook page 13, -0.083: V4 misses the title "Revision 1". A real miss.

The other 82 pages net +0.06 points (-0.38 + 0.45, in points of the mean). V3 kept: V4 is
not better on this set, it is 134 MB, and the ppu-paddle-ocr 6.9.0 release
notes measure V4 19.1 points lower on olmOCR-bench tables.

### CPU per page on a quiet machine

`bun bench/profile-paddle-stages.ts full shipped shippedV4`, 12 timed pages,
Paddle part plus Indra's detector, load average 6 to 7, two runs:

| Config | ONNX threads | CPU s per page | Wall s per page |
|---|---|---|---|
| Old (Paddle detector, line orientation on) | 4 | 26.8, 29.0 | 6.5, 7.0 |
| Shipped (Indra detector, no line orientation) | 4 | 27.9, 29.1 | 6.8, 7.2 |
| Shipped with V4 | 4 | 28.9, 28.8 | 7.0, 7.0 |

The three cost the same within 2 s. The stage changes neither save nor cost
CPU: Indra's detector adds about what line orientation took away.

### Threads per worker

Shipped with V4, same 12 pages, one process:

| intraOpNumThreads | CPU s per page | Wall s per page |
|---|---|---|
| 0 (ONNX Runtime chooses) | 26.2 | 6.4 |
| 4 | 29.9 | 7.4 |
| 8 | 66.3 | 9.0 |

8 threads on the M1 (4 performance + 4 efficiency cores) cost 2.2 times the
CPU of 4 (66.3 / 29.9) and were slower. The SDK gave a single worker all 8;
`src/device/profile.ts` now caps a worker at 4 threads. Every earlier CPU
figure in this file came from 8 threads, including the inconclusive
"75.9 and 92.8 s" comparison above.

### End to end through the SDK (`bun bench/run-sdk.ts document`, 6.9.0)

| Pool | F1 | Wall | CPU (user + sys) | Median page | Pages/min | Peak memory |
|---|---|---|---|---|---|---|
| 2 workers x 4 threads (shipped) | 0.9609 | 773 s | 5,049 s | 10.6 s | 6.7 | 2,521 MiB |
| 2 workers x ONNX Runtime default | 0.9609 | 724 s | 4,963 s | 9.7 s | 7.1 | 2,679 MiB |

The SDK reproduces the cache score exactly. The second pool is 6% faster
on one run each; repeats of one profiler config differed by up to 8% (26.8
and 29.0 s), so the shipped split stays. 58.7 CPU s per page (5,049 / 86) for the whole pipeline: Paddle,
Indra's full reading, fusion and the 2x Indra pages.

### Quick mode (`bun bench/run-sdk.ts quick`, 3 workers x 2 threads)

The old README row (0.8972) was scored before the replica fix. Under the
fixed replica, quick mode's output (Indra's own Markdown) scored 0.8912, the
same as cached Indra with the 2x rule. Indra's Markdown kept 37 bare `<` on
9 pages, which the scorer reads as tags; snow-ocr's text rules were not
applied to it. `tidyIndraMarkdown` (src/page/markdown.ts) now applies them
outside math and Indra's table tags:

| Indra Markdown | All | Even | Odd |
|---|---|---|---|
| As Indra writes it | 0.8912 | 0.8742 | 0.9077 |
| `<` as `&lt;` | 0.8969 | 0.8859 | 0.9077 |
| Plus the CJK spacing rule (shipped) | **0.8971** | 0.8859 | 0.9080 |

SDK run: F1 0.8971, median page 1.04 s, 116 pages/min, 44.5 s wall, 224 CPU
s (2.6 per page), peak memory 3,058 MiB (2,616 on the run before, same code
path without the fix). Document mode on the cache: 0.9609 / 0.9539 / 0.9677
(7 tiny-print pages use the same function).

## 2026-12-05, Windows laptop (MSI GF63 Thin "NakaNino")

Intel Core i5-11400H (6 cores, 12 threads), 16 GB, NVIDIA RTX 3050 Laptop
(4 GB, driver 610.78) and Intel UHD, Windows 11 build 26200, Bun 1.4.5,
onnxruntime-node 1.31.1. Its ONNX Runtime offers cpu, dml (DirectML) and
webgpu; no CUDA.

### GPU: DirectML removed from auto-detection

| Engine | Provider | ms per page | Text |
|---|---|---|---|
| Indra (6 pages) | CPU, 4 threads | 1,224 | 30,406 chars |
| Indra | DirectML adapter 0 (Intel UHD) | 5,827 | same |
| Indra | DirectML adapter 1 (RTX 3050, 2,465 MiB) | 3,729 | same |
| Paddle document (5 pages) | CPU, 4 threads | 6,798 | 29,953 chars |
| Paddle document | DirectML adapter 1 (RTX 3050) | 10,641 | 8,290 chars |

Paddle's text detector fails on DirectML (MaxPool node, "The parameter is
incorrect"); Paddle logs it and returns no lines, so 72% of the text was lost
with no error to the caller. Auto mode had picked adapter 0, the Intel GPU:
quick mode read 4.2 pages/min (median 19.5 s, peak 9,187 MiB) against 50.5
on the CPU, same F1. `detectGpu` now counts only CUDA on Linux, so Windows
runs on the CPU.

### CPU pool size (`EVERY=4 GPU=0 bun bench/run-sdk.ts <mode> <workers>`, 22 pages, one run each)

| Mode | Workers x threads | Pages/min | Median page | Peak memory |
|---|---|---|---|---|
| quick | 2 x 4 | 37.3 | 1.5 s | 2,080 MiB |
| quick | 3 x 4 | 37.3 | 2.2 s | 2,947 MiB |
| quick | 4 x 3 | 34.4 | 2.8 s | 3,041 MiB |
| quick | 6 x 2 (auto) | 45.0 | 3.0 s | 4,144 MiB |
| quick | 8 x 1 | 40.2 | 3.4 s | 4,899 MiB |
| document | 2 x 4 | 8.9 | 8.4 s | 5,597 MiB |
| document | 3 x 4 | 10.6 | 10.6 s | 7,460 MiB |
| document | 4 x 3 | 12.4 | 12.7 s | 9,131 MiB |
| document | 5 x 2 (auto) | 12.1 | 16.4 s | 10,472 MiB |

The automatic sizes are the best or within 3% of it. Three runs of quick
6 x 2 gave 50.5, 45.0 and 64.2 pages/min, so differences under about 20%
are inside this machine's spread. Scores on these pages are identical to the
Mac's SDK output: quick 0.8418, document 0.9665.

### CUDA in WSL2 (same laptop, Ubuntu 24.04, 8 threads and 7.7 GB given to WSL)

Setup: Windows features Virtual Machine Platform and WSL (they stayed
"Staged" until paused Windows Update was resumed), CUDA 13.3 runtime,
cuBLAS, cuFFT, cuRAND and cuDNN 9 from NVIDIA's apt repositories. ONNX
Runtime 1.31.1's provider (`libonnxruntime_providers_cuda.so`, from the
"cuda12" NuGet package) links CUDA 13, not 12. Bun skips onnxruntime-node's
install script, so the provider has to be fetched with
`ONNXRUNTIME_NODE_INSTALL=cuda12 bun node_modules/onnxruntime-node/script/install.js`.
With the CUDA 12 libraries only, the provider failed to load and ONNX
Runtime ran on the CPU without an error reaching snow-ocr.

`detectGpu` finds the GPU ("NVIDIA GeForce RTX 3050 Laptop GPU"). Engines
alone, 6 timed pages, one run each:

| Engine | Device | Wall ms/page | CPU ms/page | GPU memory |
|---|---|---|---|---|
| Indra | CPU | 1,005 | 4,793 | 0 |
| Indra | CUDA | 1,814 | 2,187 | 2,333 MiB |
| Paddle document | CPU | 5,072 | 24,514 | 0 |
| Paddle document | CUDA | 4,541 | 21,087 | 1,169 MiB |

Two Paddle models fail to start on CUDA (`unsupported conv activation mode
"HardSigmoid"` in ONNX Runtime's fused convolution) and run on the CPU; the
text is unchanged.

Through the SDK, 22 pages (`EVERY=4`, `/mnt/c/Users/PPU/wsl-e2e.sh`):

| Run | Pages/min | Median page | F1 | GPU use |
|---|---|---|---|---|
| Document, 2 CUDA workers (auto) | 6.4 | 16.6 s | 0.9664 | mean 12%, 3,958 of 4,096 MiB |
| Document, 1 CUDA worker | 7.9 | 5.2 s | 0.9664 | mean 8%, 3,957 MiB |
| Document, 2 CPU workers | **10.2** | 7.9 s | 0.9665 | none |
| Quick, 2 CUDA workers (auto) | 9.2 | 2.8 s | 0.8421 | mean 71% |
| Quick, 2 CPU workers | **50.6** | 1.4 s | 0.8418 | none |

On this GPU, CUDA is slower in both modes. A likely cause (not confirmed):
ONNX Runtime's CUDA provider searches for the fastest convolution method on
each new input shape by default, and text lines come in many shapes; the
Node binding accepts only `deviceId` for CUDA, so the search cannot be
turned off from snow-ocr. Native Windows on the CPU (5 x 2) read the same
pages at 12.1 pages/min.

## 2026-12-05, speed: stage by stage (target: SGLang's 29.1 pages/min on the M1)

SGLang's 29.1 is its batch figure (32 requests at once on a GB10 GPU); one
page at a time it reads 5.4 pages/min. The ppu engines' published batch
figures come from the GB10's 20 CPU cores (pool 10 x 2).

### Where the time goes (`bun bench/profile-stage-cpu.ts`, 12 pages, one process)

| Stage | CPU s/page, 4 threads | CPU s/page, 1 thread |
|---|---|---|
| Formulas (pix2text-mfr, 8.4 per page) | 12.0 | 6.9 |
| Paddle line recognition (91.6 lines, batches of 6) | 9.3 | 5.0 |
| Paddle layout (PP-DocLayoutV3) | 3.6 | 2.3 |
| Indra, whole page | 2.5 | 1.2 |
| Indra detection for Paddle, orientation, tables | 0.3 | 0.1 |
| Total (wall) | 27.9 (7.0 s) | 15.5 (15.5 s) |

ONNX Runtime's spinning threads make 4 threads cost 1.8 times the CPU of 1
thread for a 2.2x speed-up. The formula reader decodes without a key-value
cache (`bench/profile-formula.ts`): encoder 540 ms per formula, decoder 21.8
steps of 30 ms.

### Designs compared offline (85 pages)

| Design | F1 | Where it fails |
|---|---|---|
| Indra alone (quick) | 0.8934 | its layout reads a math paragraph as a table; dropped `$` (10 pages hold 5.3 of the 6.4 points) |
| OCRia alone | 0.8592 | no math reader; Indra beats it on 38 pages, it beats Indra on 10 |
| Paddle-first, fused (shipped) | 0.9609 | |

OCRia as a middle tier for lines Indra is unsure of: at best 2% fewer lines
for Paddle and -0.03 points (`OCRIA_MIN=0.99 bun bench/route-experiment.ts`).

### Recognition routing (`bun bench/route-experiment.ts`)

| Indra's reading kept at confidence >= | Lines left to Paddle | All | Even | Odd |
|---|---|---|---|---|
| never (shipped) | 100% | 0.9609 | 0.9539 | 0.9677 |
| 0.98 | 43.1% | 0.9611 | 0.9546 | 0.9675 |
| 0.97 | 29.9% | 0.9616 | 0.9553 | 0.9677 |
| 0 | 21.1% | 0.9599 | 0.9534 | 0.9661 |

### Formulas

With formula reading off the output has no `$`, so inline math reads as
extra words (precision 0.952 to 0.745 on a calculus slide). Of 697 formula
readings on 79 pages, 418 are inline formulas in lines Indra also read with
`$...$`; the fusion replaces those lines anyway. 109 are display formulas,
75 are inside tables (where Indra's math has unpaired `$`), 95 other inline.
Counting Indra's inline math toward a math page: shipped cache 0.9607
(-0.02), formulas-off cache 0.9572 (+0.11).

### Assisted pipeline (`THREADS=1 bun bench/run-assisted.ts a-assist`)

`src/engines/indra-assist.ts`: Indra's reading kept at confidence >= 0.97,
pix2text-mfr skips inline formulas inside a line Indra read with `$...$`
(not in tables), and Indra's math counts toward a math page.

| Pipeline | All | Even | Odd | CPU s/page, 1 thread |
|---|---|---|---|---|
| Shipped | 0.9609 | 0.9539 | 0.9677 | ~15.5 |
| Assisted | **0.9624** | 0.9573 | 0.9674 | **10.76** |

### Formula decoding (`THREADS=1 bun bench/formula-speed.ts`, 315 OmniDocBench display formulas)

| Decoder | Edit distance | Identical to ppu | Empty | CPU ms/formula |
|---|---|---|---|---|
| ppu-paddle-ocr 6.9.0 (no key-value cache) | 0.1765 | | 25 | 4,838 |
| strangelab/pix2text-mfr-onnx-cache (fp32, merged cached decoder) | 0.9995 | 25 | 314 | 744 |
| allahurodrigues/pix2text-mfr-int8-kv (int8, cached) | **0.1754** | 223 | 25 | **320** |

The merged fp32 decoder returned empty readings in this harness (a bug in
the loop for merged decoders, not debugged; the int8 export is faster and as
accurate). Both re-export breezedeus/pix2text-mfr revision bea257ed, the
checkpoint ppu-paddle-ocr ships (its encoder and decoder hashes match).
`src/engines/formula-decoder.ts` installs the int8 one; `model-files.ts`
fetches it from a pinned revision and checks SHA-256.

Assisted pipeline with int8 formulas: F1 0.9624 / 0.9573 / 0.9674 (same as
fp32), 5.64 CPU s/page at 1 thread (from 10.76).

### ONNX Runtime thread spinning (4 threads, 13 pages, one process)

| Spinning | CPU s/page | Wall s/page |
|---|---|---|
| on (ONNX Runtime default) | 9.80 | 2.49 |
| off (`session.intra_op.allow_spinning = "0"`) | 7.48 | 2.45 |

### Pool size on the M1 (`EVERY=2 bun bench/run-sdk.ts document <workers>`, 43 pages)

| Workers x threads | Spinning | Pages/min | Median page | Peak memory | CPU s/page |
|---|---|---|---|---|---|
| 1 x 4 | on | 19.7 | 2.3 s | 3,221 MiB | 11.9 |
| 2 x 4 | on | 22.5 | 4.0 s | 3,200 MiB | 17.0 |
| 3 x 2 | on | 23.9 | 5.7 s | 3,418 MiB | 13.6 |
| 4 x 2 | on | 22.5 | 7.5 s | 3,743 MiB | 15.9 |
| 2 x 4 | off | **26.3** | 3.3 s | 2,778 MiB | 11.8 |
| 3 x 2 | off | 23.2 | 5.8 s | 3,358 MiB | 12.4 |
| 4 x 2 | off | 22.1 | 7.7 s | 3,593 MiB | 14.1 |
| 5 x 1 | off | 19.5 | 10.6 s | 2,540 MiB | 12.7 |
| 6 x 1 | off | 15.2 | 16.6 s | 2,314 MiB | 16.2 |
| 8 x 1 | off | 12.6 | 29.2 s | 2,864 MiB | 19.0 |

All runs F1 0.9573 (the even half). Full 86 pages, 2 x 4, spinning off:
**24.4 pages/min**, F1 0.9624 (same as the cache run), median 3.9 s, peak
3,121 MiB, 13.1 CPU s/page. Before this study: 6.7 pages/min.

### Stages left (`THREADS=1 bun bench/profile-stage-cpu.ts`, the src pipeline)

| Stage | CPU s/page |
|---|---|
| Paddle layout (PP-DocLayoutV3) | 2.30 |
| Paddle line recognition (routed lines) | 1.28 |
| Indra, whole page | 1.12 |
| Formulas (int8, 2.1 per page) | 0.49 |
| Indra detection for Paddle, tables, orientation | 0.11 |
| Total | 5.32 |

### Layout model speed and int8 (1 thread)

| Layout model | ms/page | F1 (all / even / odd) |
|---|---|---|
| PP-DocLayoutV3 fp32 | 2,319 | 0.9624 / 0.9573 / 0.9674 |
| V3, mask output pruned (19 of 1,318 nodes) | 2,253 | same on 13 pages |
| V3 int8 dynamic (MatMul + Conv) | 910 | 0.9532 / 0.9459 / 0.9603 |
| V3 int8 static, per-channel, calibrated on 40 OmniDocBench pages (Conv) | 943 | 0.9531 / 0.9488 / 0.9573 |
| PP-DocLayoutV4 fp32 | 2,087 | (see the V4 section: -0.38) |

Both int8 layout models lose about 0.9 points on both halves; rejected.
PP-DocLayoutV4 has 6 outputs; ppu-paddle-ocr 6.9.0 reads output 0 (boxes)
and 2 to 4 (reading order), not output 5 ([N, 5], likely the page-geometry
head). Benchmars' word F1 sees neither reading order nor page geometry.

## 2026-12-06, distorted pages (`bun bench/distort.ts`, `bun bench/run-distorted.ts <kind> <variant>`)

The 86 Benchmars pages, distorted with a fixed seed per page, scored with
the same references: rot5 / rot15 / rot90 (turned on white), persp (camera
tilt, corners in by 4 to 9%, 3 degree turn), photo (persp plus page curl,
uneven light, a grey desk, 0.8 px blur, noise, JPEG 70). Synthetic: no real
curl, glare or moire, and the photo set keeps the original 1,000 px width,
so newspaper print ends up a few pixels high (harsher than a phone photo).

### Before: Paddle's deskew

| Set | base | V4 layout | unwarp | line orientation | Indra only |
|---|---|---|---|---|---|
| flat | 0.9624 | | | | |
| rot5 | 0.9373 | 0.9322 | | | |
| rot15 | 0.8829 | 0.8791 | | 0.8827 | |
| rot90 | 0.9527 | 0.9470 | | | |
| persp | 0.8273 | 0.8238 | 0.8352 | | |
| photo | 0.6433 | 0.6455 | 0.8032 | 0.6432 | 0.6923 |

Six pages scored 0.000 when turned 15 degrees (four of them newspapers, two
also at 5 degrees): Paddle's deskew measured a 15 degree page as -45 and
turned it to where the layout model found no blocks. Indra measured the same
page as 15 degrees. Line orientation changed nothing; V4 did not help (ppu
6.9.0 does not use its page-geometry output).

### After: straightened with Indra's tilt, Paddle's deskew off (src)

`readPage` turns a page Indra finds tilted by 1 degree or more back by that
angle (`untilted` in src/engines/indra.ts) and reads it again with Indra, so
both engines share one upright frame; quarter turns stay with Paddle.

| Set | base | unwarp | V4 | V4 + unwarp |
|---|---|---|---|---|
| flat | 0.9624 | 0.9388 | | |
| rot5 | 0.9524 (+1.5) | | | |
| rot15 | 0.9527 (+7.0) | 0.9225 | | |
| rot90 | 0.9527 | | | |
| persp | 0.9074 (+8.0) | 0.9174 | | |
| photo | 0.6742 (+3.1) | 0.8207 | 0.6742 | 0.8320 |

Unwarp (UVDoc) gains 14.7 points on photos and costs 2.4 on flat pages and
3.0 on turned ones, so it needs a gate that says a page is photographed.
Not built: a gate tuned on this synthetic set would learn the generator's
grey desk. PP-DocLayoutV4's page-geometry output is the natural gate.

Photo losses with unwarp: newspapers 5.1 of the 14.2 points (print too
small, see above); one page reads as nothing because Paddle's orientation
classifier turned it a quarter turn (1 of 86 photo pages; 0 of 86 flat and
0 of 86 perspective pages). Indra and Paddle agree on 84 of 86 quarter-turned
pages (Indra reports the opposite direction); a both-must-agree rule would
fix that page but Indra called 25 of 344 turned pages upright earlier.

### Full runs with the final code (`bun bench/run-sdk.ts document`, 2 x 4, 86 pages)

| Run | Pages/min | Median page | CPU s/page | F1 |
|---|---|---|---|---|
| before straightening, after hours of runs | 24.4 | 3.9 s | 13.1 | 0.9624 |
| final code, right after | 21.0 | 4.5 s | 15.2 | 0.9624 |
| final code, right after | 19.4 | 4.7 s | 16.5 | 0.9624 |
| final code, after 10 minutes idle | **27.8** | 3.4 s | 11.4 | 0.9624 |

No flat page has an Indra tilt of 1 degree or more, so straightening did not
run on them; the spread is the fanless MacBook Air (MacBookAir10,1) slowing
under long load, with 3 GB of swap in use. SGLang publishes 29.1 (batch of
32 on a GB10 GPU) and 5.4 one page at a time.

## 2026-12-07, pages Indra reads alone (`bun bench/page-gate.ts`, src/read/page-route.ts)

Quick mode (Indra only) scored 0.8971 on the flat pages, but per page it was
within 0.01 of the full pipeline on 47 of 85 scored pages. Choosing the better
reading per page by hand keeps 0.9624, so the full pipeline is wasted on about
half the pages. The losses come from pages with math or currency (`$` in an
Indra line) and pages where Indra is unsure of many lines.

Rule: Indra alone reads a page when no line has `$` and fewer than a share of
its lines are below confidence 0.97 (the threshold recognition routing uses).

| Unsure share below | Pages Indra alone | F1 even half | F1 odd half | F1 all |
|---|---|---|---|---|
| (no routing) | 0 | 0.9582 | 0.9667 | 0.9624 |
| 0.2 | 31 | 0.9578 | 0.9666 | 0.9621 |
| **0.3** | **34** | 0.9578 | 0.9666 | 0.9621 |
| 0.35 | 36 | 0.9578 | 0.9662 | 0.9620 |
| 0.4 | 39 | 0.9575 | 0.9662 | 0.9618 |
| 0.5 | 41 | 0.9567 | 0.9662 | 0.9614 |
| 0.3, and no HTML table | 22 | 0.9581 | 0.9668 | 0.9624 |

The thresholds come from the same 85 pages they are scored on; the two halves
agree, which is the only check against fitting to them. The SDK run sent
29 pages to Indra alone and 7 tiny-print pages to Indra at 2x as before; the
offline count of 34 did not leave out the tiny-print pages.

Throughput, NakaNino (i5-11400H, 6 cores, 12 threads; `GPU=0 bun bench/run-sdk.ts document`, 5 workers x 2 threads, 86 pages, runs in this order):

| Run | Routing | Pages/min | Median page | F1 |
|---|---|---|---|---|
| 1 | on (first run also fetched the int8 formula model) | 36.5 | 4.5 s | 0.9621 |
| 2 | off | 37.3 | 5.5 s | 0.9624 |
| 3 | on | 44.2 | 4.4 s | 0.9621 |
| 4 | off | 38.6 | 5.5 s | 0.9624 |
| 5 | on | 45.0 | 4.6 s | 0.9621 |

Runs 3 and 5 against 2 and 4: (44.2 + 45.0) / 2 = 44.6 against
(37.3 + 38.6) / 2 = 37.95, so +17.5%. Peak memory 11.3 GB for 5 workers.

M1, one run right after other runs (warm): 25.5 pages/min, 10.0 CPU s per
page ((747.5 user + 114.4 sys) / 86) against 11.4 cold without routing,
peak memory 2417 MiB against 3321. Not a fair pages/min comparison; a cold
run is still to do.

Distorted sets with routing (NakaNino; flat scores are identical on both machines):

| Set | Before routing | With routing |
|---|---|---|
| photo | 0.6742 | 0.6762 |
| persp | 0.9074 | 0.9078 |
| rot15 | 0.9527 | 0.9533 |

## 2026-12-07, scanned PDF pages through the page reader

`readPdfDocument` used to let Paddle read every rendered PDF page first (to
check its text layer) and pass that finished reading to `readPage`, so scans
got neither the page route, the Indra-assisted recognition nor the tilt
correction. A page without a text layer now goes straight to `readPage`;
Paddle's check still runs when the page has a text layer. The scanned slide
in `src/read/pdf.integration.test.ts` now reads through the page route
(source `indra`) in 0.97 s on NakaNino. Benchmars uses images, so its score
does not change.

## 2026-12-07, layout: int8 backbone

Per-node profile of PP-DocLayoutV3 (1 thread, 3 OmniDocBench pages,
2,782 ms/page): Conv 80% of the time, and 80% of the time falls in the
first 30% of the 1,294 graph nodes (backbone and the convolutional part of
the encoder). The input is fixed at 800 x 800: the transformer encoder
reshapes to 625 = 25 x 25 positions and the decoder anchors are constants,
so a smaller input needs those constants rebuilt (not done).

Static QDQ int8 (per-channel, MinMax, 40 calibration pages) on the Conv
nodes before a graph index; box agreement with fp32 on 10 pages (same
class, IoU >= 0.8; time on a warm Mac, 1 thread):

| Conv nodes in int8 | ms/page (fp32 in the same run) | Boxes kept |
|---|---|---|
| all 118 (earlier test, -0.9 points) | 1,014 (2,334) | 49.7% |
| before node 147 (backbone, 81) | 1,672 (2,334) | 99.7% |
| before node 260 (106) | 1,208 (2,897) | 99.3% |
| before node 300 (110) | 1,149 (2,846) | 98.0% |
| before node 400 (118) | 1,138 (2,897) | 49.7% |

The convolutions after node 300 (12 of 118) carry all the damage.

Word F1 through src's readPage with the page route (`LAYOUT=<file> bun bench/run-distorted.ts <kind> base`, NakaNino, 4 threads):

| Set | fp32 | before 147 | before 260 | before 300 |
|---|---|---|---|---|
| flat | 0.9621 (0.9569 / 0.9672) | 0.9628 (0.9569 / 0.9685) | 0.9628 (0.9569 / 0.9687) | 0.9630 (0.9567 / 0.9691) |
| photo | 0.6762 | | | 0.6756 |
| persp | 0.9078 | | | 0.9082 |
| rot15 | 0.9533 (0.9418 / 0.9645) | | 0.9520 (0.9396 / 0.9641) | 0.9512 (0.9383 / 0.9638) |

Pool throughput (NakaNino, `GPU=0 bun bench/run-sdk.ts document`, 5 x 2, 86 pages, in this order):

| Run | Layout | Pages/min | Median page | F1 |
|---|---|---|---|---|
| 1 | fp32 | 43.0 | 4.5 s | 0.9621 |
| 2 | int8 before 300 | 46.4 | 4.3 s | 0.9630 |
| 3 | fp32 | 45.0 | 4.5 s | 0.9621 |
| 4 | int8 before 300 | 47.0 | 4.2 s | 0.9630 |
| 5 | int8 before 260 | 46.7 | 4.1 s | 0.9628 |

(46.4 + 47.0) / 2 = 46.7 against (43.0 + 45.0) / 2 = 44.0: +6%. The gain is
small because layout runs only on the 50 pages the page route sends to Paddle.
The cut before node 260 is as fast in the pool and loses less on tilted pages
(-0.13 points against -0.21, both halves lower), so src uses it. It is on
Hugging Face as `snowfluke/ppu-paddle-ocr-models`
`layout/PP-DocLayoutV3-int8-backbone.onnx` (revision 2402055d, sha256
5ff3896a...; revision 2b11d37b holds the cut before node 300). src fetches
it with model-files.ts.

## 2026-12-07, unwarp only on curled pages (`bun bench/curl-gate.ts <kind>`, src/read/page-curl.ts)

A camera tilt or a turn keeps text lines straight; page curl bends them.
For each long detected line (box width at least 8 times its height and at
least 20% of the page width), the gate finds the ink centre row of the middle
third and of the two outer thirds, and divides the difference by the box
height. A page is curled when the signed median of at least 8 long lines is
above 0.04 in size; Paddle then unwarps it (UVDoc) for that call only.
V4's page-geometry output was checked first: it is a homography (roll and
two perspective terms), so it cannot see curl.

Median bow on pages with 8 or more long lines (Indra detector boxes):

| Set | Pages measured | Median | 90th percentile | Highest | Above 0.04 |
|---|---|---|---|---|---|
| flat | 72 | 0.004 | 0.010 | 0.033 | 0 |
| persp | 73 | 0.005 | 0.015 | 0.040 | 0 |
| rot15 | 55 | 0.004 | 0.012 | 0.047 | 1 |
| photo | 68 | 0.033 | 0.072 | 0.088 | 29 |

The highest perspective page is at the threshold, so the margin there is 0.
The threshold comes from the generator's curl; real phone photos can bend
less or more.

Three checks failed on the way:

- Boxes from Indra's read lines (`convert`) are mapped back through Indra's
  deskew and are taller than the ink, so the bow shrank and the gate found
  about 10 photo pages. The detector's own boxes (`indra.detect`, 70 to 80 ms
  per page) found 29. On pages the route sends to Paddle, those boxes go on
  to Paddle's text stage, so the detector runs once.
- Reusing the boxes on every page let Paddle read text inside display
  formulas it had already painted over (persp 0.9078 to 0.9052). The boxes are
  now reused only when no formula was painted; on the other pages the
  detector runs again on the painted page.
- The PDF test slide (four lines of large type) measured 0.047 flat at PDF
  size; the minimum of 8 long lines keeps it out.

Word F1 (`bun bench/run-distorted.ts <kind> base`, NakaNino, fp32 layout,
page route on; "unwarp every page" is from the 2026-12-06 run without the
route):

| Set | No unwarp | Unwarp every page | Gated (even / odd) |
|---|---|---|---|
| flat | 0.9621 | 0.9388 | 0.9621 (0.9569 / 0.9672) |
| persp | 0.9078 | 0.9174 | 0.9078 (0.8925 / 0.9227) |
| rot15 | 0.9533 | 0.9225 | 0.9531 (0.9418 / 0.9641) |
| photo | 0.6762 | 0.8207 | **0.7277** (0.6631 / 0.7908) |

The gate takes 5.2 of the 14.5 points that unwarping every photo gives
(0.7277 - 0.6762 = 0.0515; 0.8207 - 0.6762 = 0.1445). The other 39 photo
pages have little measured curl, yet unwarp still helps them, probably by
cropping the desk and correcting perspective (not measured).

Pool throughput (NakaNino, `GPU=0 bun bench/run-sdk.ts document`, 5 x 2,
86 pages, int8 layout):

| Run | Pages/min | Median page | Peak RSS | F1 |
|---|---|---|---|---|
| without the gate (above, run 5) | 46.7 | 4.1 s | | 0.9628 |
| gate, box reuse on every page | 46.6 | 4.3 s | 11,765 MiB | 0.9626 |
| gate, box reuse on every page | 45.2 | 4.1 s | 11,956 MiB | 0.9626 |
| gate, final code | 46.2 | 3.8 s | 11,572 MiB | 0.9628 |
| gate, final code | 47.4 | 4.3 s | 11,930 MiB | 0.9628 |

(46.2 + 47.4) / 2 = 46.8 against 46.7: no measurable cost; the run-to-run
spread is larger (43.0 to 45.0 for the same fp32 code). The F1 equals the
run without the gate to all digits (0.962841): no flat page is curled.

## 2026-12-07, GPU per model (`bun bench/gpu-probe.ts <model> <provider> <shape> [runs]`, NakaNino)

RTX 3050 Laptop (4 GB). Warm ms per run, 30 runs, random input; CPU at 2
threads. Native Windows for DirectML, WSL2 (8 threads, 7.7 GB) for CUDA and
the CPU column.

| Model | Input | CPU (WSL) | CUDA | DirectML, RTX (`dml:1`) |
|---|---|---|---|---|
| PP-DocLayoutV3 fp32 | 800 x 800 | 1,132 | 125 | 153 |
| PP-DocLayoutV3 int8 backbone (src) | 800 x 800 | 697 | 119 | |
| UVDoc | 712 x 488 | 158 | 15 | 25 |
| pix2text-mfr encoder fp32 | 384 x 384 | 177 | 14 | hung |
| SLANet_plus | 488 x 488 | 74 | 392 | hung |
| PP-LCNet doc orientation | 224 x 224 | 2 | 2 | |

DirectML picks adapter 0 (the Intel UHD) unless `deviceId: 1` is given, and
on the RTX it hung inside the driver on SLANet; on the Intel GPU it hung on
the formula encoder. Neither process could be killed (taskkill and
Stop-Process fail; one thread waits in the driver), so DirectML stays out.
The WebGPU provider takes no adapter choice (it rejects `powerPreference`).
On random input the layout output differs from the CPU by up to 1.2 times
its scale on CUDA (box ranking among near-equal scores), and by 4e-6 on
DirectML; on pages the F1 below is the check.

Pool runs in WSL (`GPU=0 bun bench/run-sdk.ts document`, 2 x 4, 86 pages,
in this order; the layout model alone on CUDA through a session swap):

| Run | Layout on | Pages/min | F1 | GPU memory | GPU busy |
|---|---|---|---|---|---|
| 1 | CPU | 35.9 | 0.9628 | | 0% |
| 2 | CUDA | 38.9 | 0.9623 | 2,358 MiB | 7% |
| 3 | CPU | 37.2 | 0.9628 | | 0% |
| 4 | CUDA | 39.9 | 0.9623 | 2,358 MiB | 10% |

(38.9 + 39.9) / 2 = 39.4 against (35.9 + 37.2) / 2 = 36.5: +8%, for -0.05
points. src now puts layout, UVDoc and the formula encoder on CUDA in as many
workers as GPU memory allows (1,600 MiB each, `GPU_WORKER_MIB`) and keeps
every other model on the CPU; the all-models-on-CUDA default with 2 workers
is gone. Not measured beyond 2 x 4: WSL had 8 of 12 threads and 7.7 GB.
onnxruntime-node has no CUDA provider for Linux ARM64, so the Benchmars
machine (NVIDIA GB10, ARM64) runs snow-ocr on its CPU.

## 2026-12-07, originals: the pages the benchmark reads (`IMG=data/img-orig`)

Every result above used `bench/data/img`, the site's 1,000 px previews. The
OmniDocBench originals of the same 86 pages are 1,100 to 5,000 px wide
(median 1,700; `opendatalab/OmniDocBench` `images/`, 108.8 MB). Plain engines
on the originals (`IMG=data/img-orig bun bench/run-engine.ts <engine>`, ppu
6.9.0, NakaNino) give the published scores exactly, page by page
(`bun bench/offset-probe.ts <cache> <published id>`):

| Engine | Previews | Originals | Published | Pages within 0.002 of published |
|---|---|---|---|---|
| Paddle Document v6 small | 0.9032 | 0.8956 | 0.8956 | 85 of 85 (previews: 18) |
| Indra | 0.8875 | 0.8912 | 0.8912 | 85 of 85 (previews: 42) |

So the "0.76 offset" was the image size, and a local run on the originals is
the site score. snow-ocr as tuned on the previews scored 0.9575 on the
originals (even 0.9504, odd 0.9644), against 0.9628 on the previews. The loss
sat in four colour textbook pages and two slides (`bun bench/compare-md.ts`).
Shrinking the originals before reading did not recover it (1,000 px 0.9557,
1,300 px 0.9567, 1,600 px 0.9565): the rules had fitted the preview files.

Tuned on the originals (`GPU=0 bun bench/run-sdk.ts document`, 5 x 2):

| Change | F1 | Even | Odd |
|---|---|---|---|
| As tuned on the previews | 0.9575 | 0.9504 | 0.9644 |
| Page route off | 0.9582 | 0.9515 | 0.9648 |
| Indra keeps a line at confidence 0.95 (was 0.97) | 0.9574 | 0.9505 | 0.9641 |
| ... at 0.99 | 0.9573 | 0.9499 | 0.9646 |
| ... at 0.90 | 0.9591 | 0.9521 | 0.9661 |
| 0.90 + word breaks when one line holds the other (kept) | **0.9606** | 0.9551 | 0.9661 |
| + Indra's line when Paddle's is a strict part of it (rejected) | 0.9605 | 0.9550 | 0.9660 |
| + page route off (rejected: 9% fewer pages per minute) | 0.9611 | 0.9562 | 0.9660 |
| Unlimited-OCR-2 SGLang (published) | 0.9573 | 0.9621 | 0.9526 |

The confidence sweep is not monotonic (0.95 below both 0.97 and 0.90), so
0.90 is one pick of four on the scored pages. The word-break change repairs
lines Paddle's recognizer read from Indra's tight box with a space lost
("Boblikes", "BLet's") when the two readings share their letters only in
part (src/fusion/word-breaks.ts). Offline, choosing per page between Indra
alone and the full pipeline with the answer known tops out at 0.9611
(`bun bench/route-offline.ts`), so routing rules cannot add more.

Final code on the originals (NakaNino):

| Run | F1 | Median page | Slowest / median | Pages/min | Peak memory |
|---|---|---|---|---|---|
| One process, 4 threads, one page at a time (`bun bench/run-service.ts`) | 0.9606 | 2.1 s | 7.15 | | |
| Pool 5 x 2 | 0.9606 | 3.3 s | 7.86 | 47.4 | 12,588 MiB |
| Pool 5 x 2 | 0.9606 | 3.3 s | 7.76 | 47.6 | 12,657 MiB |

No page passed Benchmars' 10x-median failure limit. 10 originals read on the
Mac (ARM64) gave the same Markdown as on NakaNino (x64) on 8 pages; the other
2 differ only inside LaTeX, which the scorer leaves out, and score the same.

## 2026-12-08, release checks on the originals (NakaNino)

Word breaks at a line edge now go in only before a capital or a digit
(src/fusion/word-breaks.ts). Pool 5 x 2, `GPU=0 IMG=data/img-orig bun
bench/run-sdk.ts document`: F1 0.9606 (even 0.9551, odd 0.9661), 46.6 pages/min,
14,682 MiB peak (12,588 and 12,657 MiB in the two runs before; the output is
identical, and the cause of the 2 GB difference is unknown). No page's Markdown
changed from the run before the edge rule.

CUDA in WSL2 (Ubuntu 24.04, RTX 3050 Laptop 4 GB, onnxruntime-node 1.31.1
with the CUDA 13 provider, 2 workers x 4 threads, both with a GPU slot).
Layout, UVDoc and the formula encoder on the GPU, the rest on the CPU.
nvidia-smi sampled every second:

| Run | F1 | Median page | Pages/min | Peak RSS | GPU memory max | GPU use mean |
|---|---|---|---|---|---|---|
| CPU, first | 0.9606 | 1.8 s | 35.5 | 6,633 MiB | 0 | 0% |
| CUDA, first | 0.9608 | 1.7 s | 36.0 | 7,129 MiB | 2,538 MiB | 15% |
| CPU, second | 0.9606 | 2.0 s | 35.4 | 6,690 MiB | 0 | 0% |
| CUDA, second | 0.9608 | 1.9 s | 38.1 | 6,886 MiB | 2,538 MiB | 16% |

Mean 37.1 against 35.5 pages/min: (36.0 + 38.1) / 2 = 37.1, (35.5 + 35.4) / 2
= 35.5, so +4.6%, with a spread of 1.5% to 7.6% between the pairs. The 8% of
2026-12-07 was on the previews. No fallback notice. 35 of 86 pages have other
Markdown on CUDA than on the CPU (199 plain-text and 112 math lines changed;
in the sample diff a table caption moves out of the table). The F1 is 0.0002
higher. Cause inferred, not measured: different rounding on the GPU moves
layout boxes of the int8 layout model. WSL on the CPU gave the same score as Windows on every page (`bun bench/compare-md.ts`).

int8 formula encoder alone (`bun bench/gpu-probe.ts <encoder_model_quantized.onnx>
<cpu|cuda> 1x3x384x384 30`): CPU 130 ms, CUDA 108 ms warm (879 ms first), max
output difference 0.27 of the output scale on random input. The fp32 encoder
on CUDA was 14 ms (2026-12-07). The int8 file gains little on CUDA.

Photo set (`IMG=data/img-distorted/photo bun bench/run-sdk.ts document`, the
src loading path for UVDoc): CPU (Windows, 5 x 2) 0.7284, CUDA (WSL, 2 x 4,
UVDoc on the GPU) 0.7308, against 0.7277 for the gate with fp32 layout
(2026-12-07). `bun run test:integration`: 10 pass on Windows and in WSL.

One process, one page at a time (`THREADS=<n> bun bench/run-service.ts
document`, Windows, CPU):

| Threads | F1 | Median page | Slowest / median | Over 10x |
|---|---|---|---|---|
| 2 | 0.9606 | 2.6 s | 8.40 | 0 |
| 4 (default, 2026-12-07) | 0.9606 | 2.1 s | 7.15 | 0 |
| 12 | 0.9606 | 1.8 s | 5.15 | 0 |

The slowest page is always scihub_j.jallcom.2003.09.015.pdf_1 (21.8 s at 2
threads). Fewer threads bring it closer to the 10x limit.

Layout model on the originals (`bun bench/run-distorted.ts flat base`, 4
threads, one process): fp32 F1 0.9606 (0.9550 / 0.9661), 3.5 s/page; int8
backbone 0.9606 (0.9551 / 0.9661), 3.3 s/page. int8 stays.

Formula encoder on CUDA (`THREADS=4 ENC_EP=cuda bun bench/formula-speed.ts`,
WSL, 315 display formulas, decoder on the CPU in both):

| Encoder | Edit distance | Same reading as CPU | Empty | Wall ms per formula |
|---|---|---|---|---|
| int8 on the CPU | 0.1707 | 315 | 22 | 317 |
| int8 on CUDA | 0.1761 | 225 | 24 | 358 |

Worse and slower, so src opens the encoder on the CPU again; only layout and
UVDoc go to the GPU. The word F1 of the pool did not show this, because the
scorer leaves LaTeX out.

Installed package (`npm pack`, then `bun add ./snow-ocr-0.1.0.tgz` in an empty
folder in WSL, Bun 1.4.5, every 9th original, 10 pages): Bun blocked the
onnxruntime-node install script; after `bun pm trust onnxruntime-node` the
CUDA provider was present without other settings. Markdown identical to the
source runs on 10 of 10 pages with `GPU=0` and with the GPU. Node.js on Linux
is not tested: NakaNino has Node 20, below the package's minimum of 22.

Final GPU set, layout and UVDoc on CUDA, encoder on the CPU (WSL, 2 x 4,
originals):

| Run | F1 | Median page | Pages/min | Peak RSS | GPU memory max | GPU use mean |
|---|---|---|---|---|---|---|
| CUDA, 1 | 0.9608 | 1.8 s | 38.5 | 6,977 MiB | 2,374 MiB | 11% |
| CUDA, 2 | 0.9608 | 1.8 s | 38.0 | 7,070 MiB | 2,374 MiB | 8% |

(38.5 + 38.0) / 2 = 38.2 against the CPU's 35.5 above: +7.8%. The CPU runs
were earlier the same morning, not interleaved with these. 32 of 86 pages
differ from the CPU Markdown (even 0.9556, odd 0.9660). The repacked
library on the GPU gave the source run's Markdown on 10 of 10 pages.

## 2026-12-08, where the remaining loss is, and two text repairs

Loss on the originals is 0.0394 (1 - 0.9606). Of the 2,510 words snow-ocr
prints beyond the reference and its extra text, 2,081 are also printed by at
least half of the 11 published engines: text on the page that the reference
leaves out (The Economist 2024-03-02 page 28 stops before the second article;
every engine scores 0.63 to 0.71 there). Ceilings with the answer known: drop
every word only snow-ocr adds 0.9660; also recover every reference word some
engine reads 0.9737. A per-line dump (`IMG=data/img-orig bun
bench/dump-lines.ts`, NakaNino, Markdown equal to the pool run on 86 of 86
pages) puts the words only snow-ocr adds mostly on lines that kept Indra's
reading (about 200) and pages Indra read alone (103); lines Paddle's
recognizer read add about 21.

Two repairs (src/page/text-repairs.ts), on every page: a letter o inside a
number becomes 0 ("£100,o0o"), and a LaTeX command in text becomes inline
math ("\lambda/2-plate"). Pool 5 x 2, `GPU=0 IMG=data/img-orig bun
bench/run-sdk.ts document`: F1 0.9608 (even 0.9552, odd 0.9662) against
0.9606 (0.9551 / 0.9661), 15 pages changed in the offline simulation, none
lower; 48.9 pages/min, 12,386 MiB peak.

Rejected: dropping a line-leading single character before a capital (a bullet
read as a letter): +0.0005 on 4 pages offline, but digits removed real
heading numbers, and the evidence is these pages only.

## 2026-12-08, 0.1.1: standalone binaries and the pool's worker role

Pool workers now get `SNOW_OCR_WORKER=1` and read their config from the last
argument, so a `bun build --compile` binary can start itself as a worker.
Pool 5 x 2 on the originals: Markdown identical to the text-repair run on 86
of 86 pages (F1 0.9608); 44.2 and 46.6 pages/min. Pages/min of the same
reading code today: 44.2, 46.6, 46.6, 48.9, so the run-to-run spread is about
10%.

Binaries (`bun scripts/binary/build-binaries.ts --all`, 172 to 200 MB), each
reading two sample images and a scanned PDF from an empty folder: macOS ARM64
(Markdown identical to the library's pool run on both pages), Windows x64 on
NakaNino, Linux x64 in WSL2 (same Markdown as Windows). In WSL the binary
first found the RTX 3050 and every GPU session failed to load the CUDA
provider library, which the binary does not embed; GPU detection now requires
that library, so the binary reads on the CPU without errors, and the npm
install in WSL still finds the GPU. linux-arm64 has no local test; the CI
smoke job on an ARM runner tests it.

## 2026-12-08, GPU in the binary, the :cuda image and under Node.js

NakaNino, WSL2 Ubuntu 24.04, RTX 3050 Laptop (4 GB), driver 610.78, CUDA 13
runtime and cuDNN 9 installed.

- Linux x64 binary, empty cache: downloaded
  microsoft.ml.onnxruntime.gpu.linux 1.31.1 (244,926,281 bytes, SHA-256
  cfb5315b...c4a2, pinned in scripts/binary/cuda-provider.ts), kept
  libonnxruntime_providers_cuda.so (284 MB) and _shared.so, and read the
  sample image and PDF on the GPU: 2,374 MiB GPU memory, 60% peak use, no
  fallback or error line. Second run reused the cache (8 s). `--no-gpu`: CPU,
  identical Markdown.
- `Dockerfile.cuda` (nvidia/cuda:13.2.0-cudnn-runtime-ubuntu24.04, 6.51 GB),
  Docker Engine and NVIDIA Container Toolkit in WSL: `--gpus all` named the
  RTX 3050 and read the image and the PDF (1,187 MiB GPU memory, no fallback);
  without `--gpus` it read on the CPU with identical Markdown.
- Node.js 22.23.5, `npm install` of the packed 0.1.1 tarball in an empty
  folder (the install script fetched the CUDA provider), 86 originals through
  the pool: GPU used by both workers, 36.6 pages/min; Bun 1.4.5 from the same
  install 37.4 pages/min; Markdown identical on 86 of 86 pages.

## 2026-12-08, held-out references

Benchmars' references are rebuilt from OmniDocBench's annotations: blocks
not marked `ignore`, in their `order`, text, LaTeX or HTML; header, footer,
page_number, abandon and table go to `reference_extra`, the rest to
`reference`. On the 86 pages this gives the same word bags as the published
reference and reference_extra on 86 of 86 pages. `bench/data/heldout.en.json`
holds 175 English OmniDocBench pages that are not among the 86, 25 from each
source type, picked with a fixed seed (20261208); `BENCH=data/heldout.en.json
IMG=data/img-heldout` runs any bench script on them.

## 2026-12-08, held-out pages: the tuned rules on 175 other pages

`BENCH=data/heldout.en.json IMG=data/img-heldout GPU=0 bun bench/run-sdk.ts document`
(NakaNino, pool 5 x 2), each tuned rule changed back with a temporary switch:

| Setting | Word F1 | Change |
|---|---|---|
| snow-ocr as released | 0.9418 | |
| Indra keeps a line at confidence 0.97 (was 0.90) | 0.9376 | -0.0041 |
| Math variables off | 0.9401 | -0.0016 |
| Text repairs off | 0.9416 | -0.0002 |
| Word-break extension off | 0.9418 | 0.0000 (on the 86 pages: -0.0015) |
| Page route off | 0.9426 | +0.0009 (9% fewer pages per minute; on the 86 pages +0.0007) |
| Plain Indra (`bun bench/run-engine.ts indra`) | 0.8634 | |
| Plain Paddle, v6 small document (`run-engine.ts paddle_small_doc`) | 0.8888 | |

snow-ocr leads in 6 of 7 source types; on newspapers plain Indra scored
0.9529 against 0.9505.

## 2026-12-08, flattening photos: ArbDR in place of UVDoc

DocUNet (Ma et al., CVPR 2018; www3.cs.stonybrook.edu/~cvl/docunet.html):
130 photo crops and 65 flatbed scans. `bun bench/make-page-sets.ts
docunet-scan` / `docunet-photo <scan output>`: each photo's reference is
snow-ocr's reading of its document's scan, so the scores measure agreement
with the flat page, not accuracy against a human reference.

UVDoc rules (NakaNino, pool 5 x 2, F1 against the scan readings):

| Rule | DocUNet 130 |
|---|---|
| Never unwarp | 0.5395 |
| Text-line bow > 0.04 (0.1.1) | 0.5659 (12 photos unwarped) |
| UVDoc grid distortion > 3 degrees, portrait | 0.7617 (104) |
| Unwarp every photo | 0.7794 |

UVDoc's grid distortion counted tilt as bend: pages tilted 15 degrees lost
1.0 point under the 3-degree rule (0.9428 against 0.9531). Unwarping every
page of the 86 originals gave 0.9392 against 0.9608.

ArbDR v1.0.0 (Wang et al., IEEE TMM 2026; github.com/chaoyunwang/ArbDR,
Apache-2.0), its Python ONNX engine (`deploy/infer_onnx.py`, 4 threads, WSL),
pages then read by snow-ocr with its own unwarping off:

| ArbDR mode | DocUNet 130 | ms per photo |
|---|---|---|
| Fast (1 F-Net step) | 0.8603 | 411 |
| Adaptive (1.12 steps on average) | 0.8618 | 932 |

Every set read as given and after ArbDR fast mode on every page:

| Set | As given | All flattened |
|---|---|---|
| 86 Benchmars originals | 0.9608 | 0.9484 |
| 175 held-out pages | 0.9418 | 0.9405 |
| DocUNet 130 | 0.5395 | 0.8603 |
| Synthetic photos | 0.6780 | 0.8652 |
| Perspective | 0.9114 | 0.9380 |
| Tilted 5 degrees | 0.9475 | 0.8844 |
| Tilted 15 degrees | 0.9486 | 0.9464 |
| Turned 90 degrees | 0.9536 | 0.8461 |

The rule needs a measure that tells a photo from a flat, tilted or turned
page. ArbDR's stage-2 grid bend (after stage 1 normalizes scale and
rotation): median 0.73 on the 86 pages, 0.71 held-out, 3.92 DocUNet, 1.03
tilted 5 degrees. Stage 1's page coverage (page outline area over image
area): median 1.03, 1.03, 0.78, 1.04. All flat pages above 2 degrees with
coverage below 0.9 were landscape slides (4 held-out pages). The rule:
portrait, not turned a quarter by Indra's reading, bend > 2 and coverage <
0.9 (src/read/page-curl.ts).

The port (src/engines/arbdr.ts) matches the Python engine: bend 1.2232
against 1.223 on assets/sample-page.png, equal to 3 decimals on four
synthetic photos, coverage equal to 4 decimals.

Real code, NakaNino, `GPU=0 bun bench/run-sdk.ts document`, pool 5 x 2:

| Set | Final rule | Predicted offline | 0.1.1 (bow rule) |
|---|---|---|---|
| 86 Benchmars originals | 0.9608, 45.0 pages/min | 0.9608 (0 flattened) | 0.9608, 47.2 pages/min |
| 175 held-out | 0.9418 | 0.9418 (0) | 0.9418 |
| DocUNet 130 | 0.8373 | 0.8390 (108) | 0.5659 |
| Synthetic photos | 0.7219 | 0.7217 (10) | 0.7277 |
| Perspective | 0.9114 | 0.9114 (0) | 0.9078 |
| Tilted 5 degrees | 0.9475 | 0.9475 (0) | |
| Tilted 15 degrees | 0.9503 | 0.9503 (11) | 0.9531 |
| Turned 90 degrees | 0.9536 | 0.9459 (5 without the quarter-turn check) | |

The 0.1.1 figures for synthetic photos, perspective and 15 degrees come from
`bench/run-distorted.ts` with the fp32 layout model (2026-12-07), not from
the pool, so they compare only roughly.

One page at a time (`bun bench/run-service.ts`, 4 threads): median 2.4 s
(2.1 s before), slowest 6.4 times the median. The bend check costs about
0.2 s on every portrait page; it is the 5% drop in pages per minute.

GPU, WSL2, RTX 3050 (4 GB), 2 workers x 4 threads, layout and ArbDR on CUDA:
86 originals F1 0.9610 (CPU 0.9608), 35.7 pages/min, GPU memory at most
2,894 MiB; DocUNet 130 F1 0.8390 (CPU 0.8373), at most 3,110 MiB; no
fallback notice. Unit tests: 59 pass on macOS and Windows (the pool test
built its fixture path with URL.pathname, which is "/C:/..." on Windows;
fixed); integration tests 13 pass on macOS and Windows (the ArbDR test had
errored on Windows without counting as a failure, because its setup ran in
an async describe body; it now runs in beforeAll).

## 2026-12-08, ppu-paddle-ocr 6.10.0: public options instead of internals

snow-ocr now uses ppu-paddle-ocr 6.10.0's options (issues #175 to #183):
`sessions` (layout and ArbDR on the GPU), its default int8 formula decoder,
the `textLines` and `readFormula` hooks (Indra's lines and formula filter),
`unwarping: { method: "arbdr", flatLimitDegrees: 2, skipLandscape: true }`
with `unwarp()` before any engine reads the page, and the PDF reader's
`pages` and typed pass-through. snow-ocr's own ArbDR port, formula decoder
and private-member wrappers are removed. The coverage condition of the
previous rule is gone with the port; offline it had kept one tilted and one
perspective page from being flattened.

NakaNino, `GPU=0 bun bench/run-sdk.ts document`, pool 5 x 2:

| Set | 6.10.0 | 6.9.0 + snow-ocr port |
|---|---|---|
| 86 Benchmars originals | 0.9608, 45.5 pages/min | 0.9608, 45.0 |
| 175 held-out | 0.9418 | 0.9418 |
| DocUNet 130 | 0.8376 | 0.8373 |
| Synthetic photos | 0.7216 | 0.7219 |
| Perspective | 0.9114 | 0.9114 |
| Tilted 5 / 15 degrees | 0.9475 / 0.9502 | 0.9475 / 0.9503 |
| Turned 90 degrees | 0.9536 | 0.9536 |

(The first pool run read 22.1 pages/min while ppu downloaded its ArbDR and
formula models; the second 45.5.) One page at a time: median 2.4 s, slowest
6.44 times the median. A 10-page scanned PDF: 35.3 s with one worker, 15.6 s
with the default pool (5 workers, runs of pages), same pages in the same
order. GPU in WSL (RTX 3050, 2 workers): 0.9610 on the originals, 0.8366 on
DocUNet, at most 3,110 MiB, no fallback. Tests: 54 unit and 9 integration
pass on macOS and Windows. The macOS binary read a 4-page PDF and an image
with its own worker processes.

## 2026-12-08, landscape photos: padding to ArbDR's shape

ArbDR resizes every input to 488 x 712 (deploy/geometry_np.py, `IMG_SIZE`),
so a landscape page is squeezed about two times sideways. The test: centre
each landscape image on a white portrait canvas of ArbDR's shape, measure
the bend, and read the flattened page.

| Landscape pages | Bend squeezed | Bend padded |
|---|---|---|
| 12 flat Benchmars slides | max 1.76 | max 3.08 (2 above 2 degrees) |
| 28 flat held-out slides | max 10.00 | max 2.80 (3 at 2.00 or above) |
| 4 DocUNet photos | 3.18 to 14.08 | 3.09 to 14.49 |

Padded and flattened, the 4 DocUNet landscape photos read 0.758 to 0.791,
0.589 to 0.643, 0.169 to 0.194 and 0.053 to 0.086: +0.036 each on average,
+0.0011 on the 130 photos. Padding does not separate flat slides from
photos at the 2-degree limit. Flattening only when both bends are above 3
separates these pages, by 0.33 degrees on 4 photos, which is too few to
trust. Landscape pages stay unflattened (`skipLandscape`).

## 2026-12-08, quarter-turned pages measured upright

A page Indra finds turned a quarter (rotation 90 or 270) is now turned
upright before ArbDR measures its bend (src/read/page-reader.ts,
`uprightQuarter`). A page that is not flattened stays as given, so only
flattened pages change.

All eight sets with the change (NakaNino, pool 5 x 2): 86 originals 0.9608,
held-out 0.9418, DocUNet 0.8376, synthetic photos 0.7216, perspective
0.9114, tilted 5 / 15 degrees 0.9475 / 0.9502, turned 90 degrees 0.9536:
the same as before, to 4 decimals. On the turned-90 pages Indra found the
quarter turn and the upright bend measured 0.8 to 1.0, so none was
flattened. Unit tests 56 and integration tests 9 pass on Windows.

Sideways photos: the 126 portrait DocUNet photos turned a quarter clockwise
(`BENCH=data/docunet-turned.json`, scratch script, references as for
DocUNet):

| Variant | Word F1 | Pages per minute |
|---|---|---|
| Upright measure | 0.8256 | 18.3 |
| Without (0.2.0) | 0.4542 | 46.1 |

The 4 landscape DocUNet photos are not turned: Indra reads them at rotation
0, so this does not reach them. Turned a quarter to portrait and flattened,
they read 0.996, 0.887, 0.963 and 0.937 (as given 0.758, 0.589, 0.169,
0.053), but turned flat landscape slides measured bends up to 8.44 degrees
(12 Benchmars and 28 held-out slides) against 2.35 to 7.43 for the photos,
so no bend limit separates them; landscape pages stay unflattened.

## 2026-12-09, the upright measure turned pages the wrong way

Indra's `rotation` is how far the page as given is turned counter-clockwise
from upright: a page turned a quarter clockwise reports 270. `uprightQuarter`
assumed the opposite and turned the page counter-clockwise by `rotation`, so
in 0.3.0 a sideways page went to ArbDR upside down, not upright. Checked on
the sample page turned both ways: Indra read the result at rotation 180.
`uprightQuarter` now turns the page clockwise by `rotation`, and
src/read/line-reader.integration.test.ts checks it against Indra (rotation 0
after the turn, both directions).

The 0.8256 for the 126 sideways DocUNet photos (previous section) was
measured with the upside-down turn. ArbDR's bend measure and flattening
worked on the upside-down pages, and Indra read the flattened page at 180.
Pages that are not turned a quarter do not change.

With the fix (NakaNino, `GPU=0 bun bench/run-sdk.ts document`, pool 5 x 2;
the fan on its quiet setting, so pages per minute run a little low):

| Set | Upside-down turn (0.3.0) | Fixed |
|---|---|---|
| 126 sideways DocUNet photos | 0.8256, 18.3 pages/min | 0.8358, 35.4 pages/min |
| 130 DocUNet photos | 0.8376 | 0.8376, 37.9 pages/min |
| 86 Benchmars originals | 0.9608 | 0.9608, 43.2 pages/min |
| Turned 90 degrees (`run-distorted.ts rot90 base`) | 0.9536 | 0.9537 |

The sideways photos read 1.0 point better and nearly twice as fast: the
flattened page is now upright, so Indra reads it once at rotation 0 and its
lines go into the fusion. The shared bend rule (`flattenIfBent`, 9d9de89)
leaves the other sets as they were.

## 2026-12-09, landscape photos

ArbDR's input is portrait, so landscape pages were never flattened. The four
landscape DocUNet photos are landscape documents (a folded letter, a
postcard), not portrait pages taken sideways, so cropping to the page would
not make them portrait.

Each landscape page of every set turned a quarter to portrait and flattened
with no bend limit (scratch script): neither the bend nor the share of the
photo the page outline covers separates photos from flat slides.

| Landscape pages | ArbDR bend | Page outline coverage |
|---|---|---|
| 4 DocUNet photos | 2.35 to 7.43 | 0.76 to 0.85 |
| 28 held-out flat slides | 0.82 to 5.30 | 0.26 to 0.95 |
| Tilted 15 degrees (flat slides) | 1.32 to 9.41 | 0.33 to 0.73 |

The flat DocUNet scan measured coverage 0.79, so ArbDR's outline does not
follow the frame.

What separates them is how Indra reads the result. Each landscape page with
bend above 2 was read as given and flattened (turned back to landscape),
through the real page reader. With unsure share = 1 - Indra's mean line
confidence, the share left after flattening:

| Pages | Unsure share left | Word F1, as given -> flattened |
|---|---|---|
| DocUNet 10_1, 10_2, 9_2, 9_1 | 0.03, 0.19, 0.19, 0.23 | 0.169 -> 0.963, 0.053 -> 0.937, 0.589 -> 0.887, 0.758 -> 0.996 |
| Flat pages that read worse flattened (19) | 0.53 or more | e.g. 1.000 -> 0.911, 0.842 -> 0.750 |
| Flat pages at 0.3 or less (2) | 0.18, 0.27 | 1.000 -> 1.000, 0.978 -> 0.983 |

Rule (src/read/page-curl.ts): a landscape page is turned a quarter, measured
and flattened by ArbDR, turned back, and kept when Indra's unsure share is
at most 0.3 of the page's as given. Only four real photos back the limit.

NakaNino, `GPU=0 bun bench/run-sdk.ts document` (5 x 2) and
`bun bench/run-distorted.ts <kind> base`, fan on its quiet setting:

| Set | Before | With the rule |
|---|---|---|
| 130 DocUNet photos | 0.8376, 37.9 pages/min | 0.8547, 34.7 pages/min |
| 175 held-out | 0.9418 | 0.9418, 41.4 pages/min |
| 86 Benchmars originals | 0.9608, 43.2 pages/min | 0.9608, 38.9 pages/min |
| Perspective | 0.9114 | 0.9108 |
| Tilted 5 / 15 degrees | 0.9475 / 0.9502 | 0.9474 / 0.9504 |
| Synthetic photos | 0.7216 | 0.7212 |

DocUNet gains the predicted 0.0170 (2.2147 F1 points over 130 photos). The
12 landscape slides of the 86 now get an ArbDR measure and some an extra
Indra read; that work is about 14 s over 5 workers, about 2.5% of the run,
so most of the 43.2 -> 38.9 is likely the fan setting (not measured apart).

## 2026-12-09, text lines with ppu-paddle-ocr 6.11

`bun bench/run-lines.ts [kind]` (NakaNino, pool in quick mode, CPU): each
page read by `recognize()`, its lines joined one per row, word F1 against
the reference. All variants include the landscape rule.

| Variant | 86 originals | 130 DocUNet | Turned 90 | Synthetic photos |
|---|---|---|---|---|
| Indra alone | 0.8819 | 0.7849 | 0.8510 | 0.7219 |
| + `orient()` | 0.8819 | 0.7849 | 0.8616 | 0.7219 |
| Paddle reads every unsure line (< 0.90), no orient | 0.8877 | 0.7939 | 0.8510 | 0.7045 |
| Paddle kept where surer than Indra, no orient | 0.8748 | 0.7954 | 0.8510 | 0.7214 |
| + `orient()` | 0.8748 | 0.7954 | 0.8697 | 0.7214 |
| D: every unsure line, Indra's word breaks, `orient()` | **0.8891** | 0.7931 | **0.8768** | 0.7046 |
| E: surer only, Indra's word breaks, `orient()` | 0.8762 | 0.7947 | 0.8696 | 0.7215 |

Paddle's confidence does not compare with Indra's: keeping Paddle's
reading only where it is surer read the originals worse than Indra alone.
On the synthetic photos, D read 22 pages worse and 8 better; the worst are
blurry magazine pages, where the re-read also took 6 to 21 s. Gates tried
and dropped: the page's mean confidence rising after the re-read (photos
0.7189 to 0.7214), and Indra's mean page confidence (no threshold keeps the
gains: at 0.80 the originals +0.0011 and the photos -0.0049 against
`orient()` alone). D shipped (decision 2026-12-09). Speed, pages per minute:
originals 112 -> 103, synthetic photos 122 -> 76.

Paddle's `orient()` and Indra's `rotation` count in opposite directions (a
page turned a quarter clockwise: Paddle 90, Indra 270). snow-ocr now reports
every page's rotation as Paddle counts, the counter-clockwise turn that makes
the page upright; before, pages Indra read reported Indra's count.

One run of the `orient()` variant hung for 25 minutes with one worker that
never reported ready, and did not happen again. The pool now stops a worker
that is not ready within 10 minutes (b819e53).

## 2026-12-11, OCRia-nano 1.5 (ppu-ocria-nano 0.2.0)

`bun bench/score-engine.ts ocria-v1.0 ocria` on the 86 Benchmars pages (site
previews, Apple M1, one process):

| Engine | F1 | Even | Odd | Median page |
|---|---|---|---|---|
| OCRia-nano 1.0 (0.1.0) | 0.8592 | 0.8251 | 0.8925 | 485 ms |
| OCRia-nano 1.5 (0.2.0) | 0.8707 | 0.8520 | 0.8889 | 876 ms |
| Indra alone (quick), for reference | 0.8934 | | | |

OCRia 1.5 as the second tier for lines Indra is unsure of
(`OCRIA_MIN=<m> bun bench/route-experiment.ts`), share of lines left to
Paddle and F1:

| Indra threshold t | No OCRia | OCRIA_MIN 0.99 | OCRIA_MIN 0.95 | OCRIA_MIN 0.9 |
|---|---|---|---|---|
| 0.99 | 68.2%, 0.9611 | 51.2%, 0.9610 | 25.3%, 0.9588 | 24.0%, 0.9586 |
| 0.95 | 22.9%, 0.9610 | 22.6%, 0.9609 | 21.7%, 0.9596 | 21.3%, 0.9595 |
| 0.9 | 21.7%, 0.9610 | 21.6%, 0.9610 | 21.2%, 0.9600 | 21.0%, 0.9599 |

No accuracy gain: at best it takes 17 points of lines from Paddle at the same
F1, and OCRia's own pass costs more than those lines. Not adopted.

## 2026-12-11, Benchmars v2 page sets

Benchmars v2 (updated 2026-12-10) scores 1,565 pages: 755 OmniDocBench, 420
ParseBench text pages and 390 DocParsingBench pages. snow-ocr 1.0.0 scored
0.9238, Unlimited-OCR-2 (SGLang) 0.9377. Rebuilt here
(`bun bench/make-page-sets.ts parsebench | docparsingbench`, checked with
`bun bench/check-v2-refs.ts`):

| Set | Pages | References against the site's sample pages |
|---|---|---|
| ParseBench (`parsebench.en.json`, images rendered at 200 dpi) | 461 (site: 420, by a language test it does not publish) | 440 published (engine, page) scores, mean difference 0.00005, max 0.0037 |
| DocParsingBench (`docparsingbench.en.json`) | 384 (site: 390) | 385 scores, mean difference 0.0014, max 0.0202 |

Baseline, `bun bench/run-sdk.ts document 5` on NakaNino (i5-11400H, CPU),
by source with `bun bench/score-dir.ts`: DocParsingBench 0.9044 (site
0.9049), within 0.002 of the site on every source. ParseBench 0.8785 on 461
pages; on the sources in both sets within 0.011 of the site.

Where snow-ocr 1.0.0 loses to Unlimited-OCR-2 on the site (page count x F1
difference): scanned pages (ParseBench text_ocr) 4.96, manufacturing SOPs
4.28, slides 2.43, books 2.17, colorful textbooks 1.97, of 21.8 in all.

### Small print fused

90 of the 94 SOP pages are small images (about 600 x 850 px) with print
under `TINY_PRINT_PX`, so Indra alone read them at 2x size, and the text of
their drawings and charts, which the reference leaves out, went into the
Markdown (SOP recall 0.9697, precision 0.7392). Now Paddle's pipeline also
reads the 2x page and fusion's figure rule applies (`source:
"fusion-upscaled"`).

| Set | Before | After | Pages per minute |
|---|---|---|---|
| 86 Benchmars originals | 0.9608 | 0.9608 | 36 -> 38 |
| 175 held-out OmniDocBench | 0.9418 | 0.9418 | 40 -> 40 |
| ParseBench, 461 | 0.8785 | 0.8785 | 94 -> 86 |
| DocParsingBench, 379 scored | 0.9044 (even 0.9016, odd 0.9072) | 0.9229 (0.9165, 0.9293) | 62 -> 46 |
| of which SOPs, 94 | 0.8115 (0.7942, 0.8288) | 0.8893 (0.8654, 0.9132) | |

None of the 261 OmniDocBench pages here (86 originals, 175 held-out) nor
the 461 ParseBench pages took the small-print route; the projection assumes
the site's other 494 OmniDocBench pages do not either. Of the
146 small-print pages, 86 gain and 36 lose; the largest loss
(education_english_00082, -0.50) is figure text the reference counts.
Fusing only where Paddle finds a table kept 1.90 of the 7.02 page-points.
Projected on the site's page counts: +7.24 page-points, +0.0046 F1.

Page sets with small-print pages, before and after (`bench/run-sdk.ts
document 5`, all / even / odd):

| Set | Small-print pages | Before | After |
|---|---|---|---|
| 86 site previews (`bench/data/img`) | 7 | 0.9618 (0.9564/0.9672) | 0.9629 (0.9582/0.9675) |
| Perspective | 9 | 0.9114 (0.8966/0.9258) | 0.9142 (0.8963/0.9317) |
| Tilted 5 degrees | 8 | 0.9475 (0.9355/0.9592) | 0.9496 (0.9392/0.9599) |
| Tilted 15 degrees | 7 | 0.9502 (0.9414/0.9588) | 0.9504 (0.9410/0.9597) |
| Turned 90 degrees | 8 | 0.9536 (0.9446/0.9623) | 0.9531 (0.9429/0.9630) |
| Synthetic photos | 2 | 0.7216 (0.6887/0.7538) | 0.7234 (0.6891/0.7569) |

Page time, `bench/run-service.ts document` on the 94 SOP pages one at a
time: median 3,428 ms, slowest 11,534 ms (3.36 times the median; the site
fails a page at 10). Peak memory of the 5-worker pool on DocParsingBench:
11,612 MiB, against 11,650 before.

### Not adopted

- Indra-alone route off (every page fused), with small print fused:
  originals 0.9614, held-out 0.9426, DocParsingBench 0.9288, ParseBench
  0.8747; projected +0.0007 F1 for 20 to 35% fewer pages per minute.
- 3 x 3 median filter before Indra on the 112 scanned pages: 0.8656 ->
  0.8442 (even 0.8813 -> 0.8679, odd 0.8499 -> 0.8205).
- On scanned pages the route sends 43 to fusion, which scores 0.7486
  against Indra's 0.7719 there (-1.00 page-points); Indra itself misreads
  speckled scans (detection loses whole lines).

### Scanned pages: where the words go (2026-12-11)

The 112 ParseBench `text_ocr` pages, quick mode (Indra alone) on the Mac,
CPU, 4 workers: 0.8655 (even 0.8498, odd 0.8813), the same as on NakaNino.
Site: snow-ocr 0.8674, Unlimited-OCR-2 0.9160.

Fusion is worse than Indra on these pages for both precision and recall: the
route sends the pages where Indra is unsure, and Paddle's recognizer reads
those degraded lines worse still (`lowq` precision 0.41 against 0.61).

Indra's detector reads every page at a long side of 1,024 px
(`det_long_side` in the model's meta.json) and only reruns larger when the
median box is under 9 px there. On dense print the lines merge into blobs
taller than 9 px, so the rerun does not start: `protest` (1,700 x 2,800 px)
has 36 lines found of about 80, recall 0.23. Drawing the page at 2x does not
help, because the detector resizes it back to 1,024.

| Detector long side | 112 scans | Even | Odd |
|---|---|---|---|
| 1,024 (default) | 0.8655 | 0.8498 | 0.8813 |
| 1,536 | 0.8606 | 0.8407 | 0.8805 |
| 2,048 | 0.8642 | 0.8485 | 0.8799 |
| Best of the three per page (answer known) | 0.8794 | | |

`protest` recall goes 0.23 -> 0.98 at 1,536, but `orientedtex` loses 0.89 and
most other pages lose a little. The most a per-page choice can give is
(0.8794 - 0.8655) x 112 = 1.56 page-points; a gate that finds merged lines is
the open question. The rest of the scan loss is character misreads on
degraded print (`das`: "organtzaton", "audil"), letter-spaced words, and form
line numbers the reference leaves out.

### Dense print

`src/engines/dense-print.ts`: when Indra's lines overlap (share >= 0.02),
the detector runs at 1,024 and at 1,536 px. If the larger side finds 1.5
times as many boxes, about 1.5 times as tall (1.2 to 1.8), and less
overlapped, every later step reads the page with the detector at 1,536.
The thresholds come from the 112 scans above, so this set is not held out.

| Set (Mac, CPU, 4 workers) | Pages that take it | Before | After |
|---|---|---|---|
| ParseBench 461, quick | 3 (`protest`, `scanbook`, `topofthenews`) | 0.8807 (0.8773/0.8842) | 0.8821 (0.8773/0.8869) |
| ParseBench 461, document | 2 (`protest`, `topofthenews`) | 0.8785 (0.8776/0.8793) | 0.8800 (0.8776/0.8825) |
| 86 Benchmars previews, quick | 0 | | unchanged |

Document mode: `protest` 0.184 -> 0.969, `topofthenews` unchanged;
(0.969 - 0.184) / 461 = +0.0017. The even half does not change, so the
rule rests on one page, and `protest` is not among the site's 150 published
sample pages: its gain on the site is unknown. The document baseline is
NakaNino's run; 4 handwriting and misc pages that did not take the rule differ
by -0.038 to +0.006 between the two machines. The check runs in full on 70
of 461 ParseBench pages and 24 of 86 previews: 4.3% to 4.6% of page time in
quick mode, 1.5% in document mode. The dense newspapers do not pass the overlap check,
which is wanted: on the WSJ preview the larger side scored 0.902 against
0.922.

NakaNino, document mode, 5 workers, against the runs before (all / even / odd):

| Set | Pages that take it | Before | After |
|---|---|---|---|
| 85 Benchmars originals | 0 | 0.9608 (0.9552/0.9663) | same |
| 175 held-out OmniDocBench | 1, no change | 0.9418 (0.9433/0.9403) | same |
| DocParsingBench, 379 | 0 | 0.9229 (0.9165/0.9293) | same |
| ParseBench, 461 | 2 | 0.8785 (0.8776/0.8793) | 0.8802 (0.8776/0.8827) |
| 85 previews, perspective, tilted 5 and 15, turned 90 | 0 to 2, -0.002 to 0 | | same to 4 decimals |
| Synthetic photos | 1 (Globe and Mail +0.016) | 0.7234 | 0.7236 |

Every page that did not take the rule read the same as before. Page time
(median, slowest over median, total) moved by no more than between two
runs of one code. ParseBench's slowest page is 13.1 times the median before
and 13.5 after (pool of 5).

`paper8col` (5,296 px) is the slowest ParseBench page in both pool runs
(NakaNino before, the Mac after), so the two ratios do not compare; its time
one page at a time is not measured.

ppu-indra-ocr 0.3.2 takes the detector's long side per call
(`detLongSide`, PT-Perkasa-Pilar-Utama/ppu-indra-ocr#35), so `src` no
longer sets a field of its pipeline. With 0.3.2 the 86 previews and the 3
ParseBench pages that take the rule give the same Markdown as with 0.3.1
(Mac, document mode).

### Fused route on scans: no page signal found

Paddle's recognizer reads degraded print worse than Indra (`lowq`: Indra
"contribuirán económicamente", Paddle "coetboisãa cconémicaniçnte"), so
the lines it re-reads lose words. Signals that did not separate these
pages from OmniDocBench pages where fusion gains: Indra's mean line
confidence, its unsure and low-confidence shares, and the share of pure
white among light pixels (scans: median 0.917; OmniDocBench originals
0.934).

### Headers, footers and page numbers in the Markdown

ParseBench's reference counts page headers, footers and page numbers;
DocParsingBench's leaves them out; OmniDocBench puts them in
`reference_extra`. snow-ocr leaves them out (`leftOutOfMarkdown`,
`src/page/markdown.ts`; Indra's `furniture` option off). Both switched on,
NakaNino, document mode, against the dense-print runs:

| Set | Before | After | Page-points | Pages up / down |
|---|---|---|---|---|
| ParseBench, 461 | 0.8802 (0.8776/0.8827) | 0.8963 (0.8923/0.9004) | +7.44 | 186 / 3 |
| DocParsingBench, 379 | 0.9229 (0.9165/0.9293) | 0.9075 (0.9040/0.9110) | -5.84 | 11 / 224 |
| 85 originals | 0.9608 | 0.9609 | +0.01 | 2 / 1 |
| 175 held-out | 0.9418 | 0.9423 | +0.09 | 10 / 6 |

By route, ParseBench gains on Indra-alone pages (+3.51) and fused pages
(+3.93); DocParsingBench loses on all three: Indra alone -0.79, fused
-0.92, small print fused -4.14 (the SOPs' document-control headers). No
route separates the two conventions. At the site's page counts:
ParseBench 7.44 x 420/461 = +6.78, DocParsingBench -5.84 x 390/379 =
-6.01, OmniDocBench 0.10 x 755/260 = +0.29; net +1.06 page-points
(+0.0007 F1). Leaving headers out only on small-print pages would net
about +5.3, but only DocParsingBench has such pages, so that rule would be
fitted to one dataset's convention.

Adopted (decision 2026-12-11): the Markdown keeps them, for +1.06
page-points at the site's page counts. ParseBench quick mode on the Mac,
with headers: 0.8969 (0.8914/0.9024), against 0.8821 without.

### Paddle confidence floor (adopted)

`PADDLE_MIN_CONFIDENCE` in `src/fusion/fuse-page.ts`: a line of one text
segment that Paddle's recognizer re-read below confidence 0.9 takes Indra's
reading (unless Indra's has a `$`). NakaNino, document mode, 5 workers,
against the headers-on runs of the same machine (all / even / odd):

| Set | Before | After | Page-points | Pages up / down |
|---|---|---|---|---|
| 85 originals | 0.9609 (0.9552/0.9665) | 0.9609 (0.9552/0.9664) | -0.01 | 0 / 1 |
| 175 held-out | 0.9423 (0.9431/0.9415) | 0.9426 (0.9438/0.9415) | +0.06 | 2 / 0 |
| DocParsingBench, 379 | 0.9075 (0.9040/0.9110) | 0.9076 (0.9042/0.9110) | +0.04 | 4 / 2 |
| ParseBench, 461 | 0.8963 (0.8923/0.9004) | 0.8979 (0.8937/0.9022) | +0.74 | 17 / 6 |

At the site's page counts: 0.74 x 420/461 + 0.05 x 755/260 + 0.04 x 390/379
= +0.86 page-points. DocParsingBench in quick mode with headers: 0.8766
(0.8763/0.8769).

### Dollar signs in tables (adopted)

The scorer removes `$...$` as math before it reads words, pairs the signs
across the whole page, and takes `\$` as a sign too. In both OmniDocBench
and DocParsingBench the tables are in `reference_extra`, so the main
reference never pairs a table's sign with a sign in the prose. snow-ocr's
Markdown did: a price column with an odd number of signs deleted the prose
after the table up to the next sign (`dpb finance_financial_report_00029`:
451 words, recall 0.38; held-out `newspaper_fe5ed..._4`: 770 words, recall
0.31).

`isolateTableDollars` (`src/page/markdown.ts`), the last step of both
Markdown writers: a table with an odd number of signs loses its last one,
and a table that follows an odd number of signs loses all of its own.
Applied to the saved pages of the confidence-floor runs (a pure pass over
the Markdown, so the same as a new run):

| Set | Before | After | Page-points | Pages up / down |
|---|---|---|---|---|
| 85 originals | 0.9609 | 0.9609 | 0 | 0 / 0 |
| 175 held-out | 0.9426 | 0.9494 | +1.18 | 2 / 0 |
| DocParsingBench, 379 | 0.9076 | 0.9120 | +1.66 | 11 / 0 |
| ParseBench, 461 | 0.8979 | 0.8979 | 0 | 0 / 0 |

The 11 DocParsingBench pages are financial reports and one research report.
The held-out gain rests on 2 pages of 175, so its projection to 755 pages
(+3.4) is uncertain; DocParsingBench alone is +1.7 at the site's count.

Not adopted, simulated on the same pages: taking the signs out of every
table cell (DocParsingBench +0.73, 6 pages down: the table's signs pair
inside `reference_extra` too, and the same pairs in the output keep
precision), and dropping literal signs in prose (originals -0.67, held-out
-1.02, DocParsingBench -1.28, ParseBench +1.48: OmniDocBench's reference
pairs currency signs in prose, ParseBench's word bags have none, and no
page feature tells the two apart).

## 2026-12-11, where the rest of the gap is

### Correction: headers, footers and page numbers

The +1.06 page-points above is wrong. It scaled the local ParseBench set as
one block, and that set holds 12 sparse pages where the header is most of
the page (+2.65 of the +7.44). The site has 2 sparse pages, and snow-ocr
already scores 1.0 on them. Which two is not published; locally the sparse
pages that score 1.0 without headers are `agenda`, `notes` (1 reference word
each), `dinner` (58) and `numbers` (29).

Weighted by the site's page count per document type (headers-off and
headers-on runs of NakaNino, `d1-*` and `f1-*`):

| Rule | ParseBench | DocParsingBench | OmniDocBench | Net |
|---|---|---|---|---|
| Printed on every page | +4.52 | -6.00 | +0.18 | -1.30 |
| Printed, except on pages read at 2x (small print) | +4.52 | -1.72 | +0.18 | +2.98 |
| Printed when the page's long side is 1,000 px or more | +4.52 | -0.88 | +0.18 | +3.82 |
| Printed when the body has 50 words or more | +4.51 | -3.69 | +0.22 | +1.04 |
| Printed when they are 10% of the words or less | +2.69 | -1.74 | +0.18 | +1.14 |

The two rules that gain select DocParsingBench's 72-dpi pages (612 x 792
px, mostly datasheets), so they fit one dataset's convention. Position does
not separate the conventions: without the furniture in the top 12% of the
page DocParsingBench gains 2.95 and ParseBench loses 3.09; for the bottom
12%, +2.73 and -3.32 (`bench/simulate-drop.ts`). The same kinds of words
are counted in one set and left out in the other ("www.rohm.com 2011 ROHM
Co., Ltd. All rights reserved" against "www.beyondtrust.com ... All rights
reserved").

### Gap by document type

Site scores of snow-ocr 1.0.0 and Unlimited-OCR-2, times the site's page
count (`breakdowns` of data/ocr_v2.en.json): of 21.8 page-points, scanned
pages 4.96, SOPs 4.28, slides 2.43, books 2.17, textbooks 1.97, simple text
1.67, exam papers 1.18, academic papers (DocParsingBench) 1.14, academic
papers (OmniDocBench) 0.88, handwriting 0.78, miscellaneous 0.74, magazines
0.60. snow-ocr leads on newspapers (0.66) and three small types.

On the 146 sample pages with both outputs, snow-ocr 1.0.0 leads by 1.32
page-points (median page difference 0.0000): Unlimited-OCR-2 fails two
pages there (Chicago Tribune 0.07, a DocParsingBench paper 0.02). The
sample does not show where the 21.8 points are.

On the site Indra alone beats snow-ocr 1.0.0 on scanned pages (0.8780
against 0.8674), miscellaneous pages (0.8694 against 0.8476) and
handwriting (0.5266 against 0.5044): Paddle's re-read of degraded lines
(the confidence floor above). With the floor, the fused scans score as
quick mode does (0.8234 against 0.8240 on 53 pages).

### Loss per page (1 - F1), 1,100 local pages

Total 92.6 page-points; the worst 100 pages hold 51%, the worst 25 hold
22%. Kinds among the worst pages, with examples:

- A reference of a few words on a page that is a chart, a diagram or a
  table set as a picture (`<img src=image_url>` in DocParsingBench), read
  as a table or as text: `dpb finance_financial_report_00047` (bar chart,
  F1 0.09), `dpb research_academic_paper_00050` (reaction scheme, 0.36),
  `dpb manufacturing_operation_sop_00086` (part-number diagram, 0.03),
  `PPT_session 10_page_022` (OmniDocBench `table_mask`, 0.22).
- Words of the reference that the image does not show
  (`page-1f9a7efa...`: a withdrawal sheet whose box is blank), or a
  reference for more than the page given (`pb text_ocr 012-25`, recall 0.42).
- References with reading errors of their own (Federal Register scans:
  "wrillen commenls ol submilted"), or with words joined ("anapproximate").
- Dollar signs (next section).
- One page that pdftoppm rendered blank (`pb text_multicolumns 2col`); the
  site renders its own.

### Dollar signs in prose

OmniDocBench's reference keeps currency signs, and its annotators wrote some
percentages and footnote marks as math (`$60\%$`, `$^\dagger$`; 147 of 507
percent signs on the English pages). The scorer pairs all of them in page
order. `magazine_TheEconomist.2024.03.02_page_028`: one `\$` pairs with the
opening sign of `$^\dagger$`, whose closing sign pairs with the opening sign
of `$60\%$` 535 words later, so the reference lacks those 535 words of
prose and a correct reading scores precision 0.55. Three such pages
(Economist, Boston Globe, WSJ) hold 1,126 of the 1,691 extra words that the
originals have inside annotated text blocks.

Policies for snow-ocr's own literal signs in prose, simulated on the saved
pages (page-points: originals, held-out, DocParsingBench, ParseBench):
dropping all -0.67, -1.02, -1.72, +1.48; dropping them on pages that also
have math -0.22, -0.02, -0.10, 0; on pages with exactly 2 signs 0, +0.03,
-0.04, +0.75. OmniDocBench and DocParsingBench pair currency signs, and
ParseBench's word bags have none; no count or mix of signs tells them
apart. The signs stay. Writing percentages as math is not an option: the
annotators did it for 29% of them.

### OmniDocBench: extra and missing words by region type

`bench/attribute-odb.ts` gives each extra word to the OmniDocBench region
it was printed in. Page-points a perfect rule would gain on the 175
held-out pages by not printing the extra words of one region type: text
blocks 1.86 (82 pages: the dollar pairs above, math tokens, misreads),
figures 0.99 (12 pages, 0.72 of it one page-size infographic,
`jiaocaineedrop_chem-441760.pdf_165`), `table_mask` 0.65 (1 page), tables
0.56 (5 pages, one table of numbers with superscript letters), `text_mask`
0.55 (5 pages). On the 85 originals: text blocks 1.34, nothing else over
0.2. Figure text comes from the Indra route (515 of 523 words): Indra's
layout has no figure label.

No kind of printed block is a net source of extra words on ParseBench's
scans or on OmniDocBench's fused pages (`bench/simulate-drop.ts`, every
rule negative or under 0.1), except whole tables on OmniDocBench (+1.08, of
which two pages hold 1.1).

### Not adopted

- Indra's detector at 1,536 or 2,048 px on the 74 local newspaper and
  magazine pages (quick mode, Mac): 0.9494 at 1,024, 0.9482, 0.9474. Recall
  +0.004, precision -0.005: the larger pass finds more text in pictures and
  advertisements. The best size per page, answer known, is +0.19 points.
- More tokens marked as math on pages with 2 or more formulas (lone capital
  letters, `y-coordinate`, `(0,0)`, `y_0`, a number compared with a formula):
  all five +0.83 page-points at the site's page counts (originals +0.09,
  held-out +0.22, DocParsingBench -0.14, ParseBench +0.07); without the
  capitals +0.37 and no set down by more than 0.01. On the 37 local exam
  pages single letters and digits are 535 of the 861 extra tokens. Not
  built yet.

### Tables on Indra's layout go to the fused route (adopted)

Indra's layout has no label for a chart, and gives charts and diagrams the
label Table. On its own route their axis numbers and legends were printed
(`dpb finance_financial_report_00052`: 7 charts, F1 0.43). Now
`indraIsEnough` (`src/read/page-route.ts`) is false when Indra's layout holds
a Table block, so Paddle's layout reads the page: it has a chart label, and
the figure rule leaves the chart's text out. NakaNino, document mode, 5
workers, against the runs with the dollar-sign rule (all / even / odd):

| Set | Before | After | Page-points | Pages up / down | Page time |
|---|---|---|---|---|---|
| 85 originals | 0.9609 (0.9552/0.9664) | 0.9614 (0.9561/0.9666) | +0.04 | 4 / 0 | +16% |
| 175 held-out | 0.9494 (0.9495/0.9493) | 0.9542 (0.9503/0.9582) | +0.84 | 10 / 1 | +8% |
| DocParsingBench, 379 | 0.9120 (0.9056/0.9184) | 0.9175 (0.9123/0.9228) | +2.11 | 21 / 2 | +6% |
| ParseBench, 461 | 0.8979 (0.8937/0.9022) | 0.8958 (0.8895/0.9021) | -0.98 | 9 / 10 | +10% |

ParseBench's -0.98 is one Hebrew page (-0.954, next section); the other 49
pages that changed route sum to -0.03. Of the held-out +0.84 one page gives
0.67 (`jiaocaineedrop_chem-441760.pdf_165`, an infographic). By document
type on DocParsingBench: financial research reports 0.9235 -> 0.9611,
financial reports 0.9407 -> 0.9578, academic papers 0.9020 -> 0.9090.

Checked on the fused pages with the layout's labels in the dump
(`bench/simulate-drop.ts`): leaving out charts kept as content gains 0.04
on DocParsingBench, and leaving out tables below a structure score of 0.9
or 0.98 loses on every set. Not built.

### Pages Paddle cannot read (adopted)

Paddle's recognizer (PP-OCRv6 small) has letters for Latin, Chinese,
Japanese and Greek only (its dictionary: 633 Latin, 62 Greek, 15,910 Han,
233 kana characters). On the Hebrew ParseBench page that the table rule
sent to it, Paddle's page orientation turned the page, every line was read
as Latin letters, and the page took 22.9 s (F1 0.963 -> 0.009).
`paddleCannotRead` (`src/read/page-route.ts`): a page where most letters of
Indra's reading are in another script stays with Indra. Against the run
above: ParseBench 0.8958 -> 0.8979 (`hebrew` +0.954, `khmer` +0.015, `dhaka`
-0.007); originals and held-out unchanged, page for page.

### Sideways print (adopted)

`dpb research_academic_paper_00019`: a table set sideways, with the page
number and a download note upright. Indra read the page as upright and
found 2 lines; Paddle's pipeline returned an empty table. Turned a
quarter, Indra finds 40 lines. `src/read/sideways.ts`: when Indra finds 10
lines or fewer and no turn, its detector reads the page turned a quarter;
6 or more lines at least 4 times as wide as tall, and at least twice the
upright page's count, mean the print runs sideways, and every later step
reads the turned page. Of 1,106 local pages the count rule passes 2 (the
page above with 1 wide line upright and 25 turned, and a scan with 50 and
215 that the 10-line limit leaves out). Raw box counts do not work: turned
slides show more boxes than upright ones (8 against 73).

Against the run above: DocParsingBench 0.9175 -> 0.9198 (that page 0.071 ->
0.947, no other page changed); ParseBench, originals and held-out: no page
turned. The check ran on 40 of 1,100 pages and took 6.6 s of 5,971 s of
summed page time (0.1%; `timings.sidewaysCheck` of the next run). The 4% by
which DocParsingBench's summed page time rose in this run (2,328 -> 2,421 s)
was the difference between two runs: the run after it, with the check
timed, took 2,415 s.

Debt: no test checks `Page.rotation` or the frame of the boxes on a page
that was turned this way; the integration test covers the decision only.

### Math tokens on formula pages (adopted)

On a page with 8 or more formulas (`DENSE_MATH_MIN_FORMULAS`,
`src/fusion/math-variables.ts`): a lone capital other than A and I, a
variable joined to a word (`y-coordinate`), short terms in parentheses
(`(0,0)`), a written-out subscript (`y_0`), and a number or letter compared
with the formula beside it (`$x$ > 1`) become math. The 111 local exam,
academic and book pages of OmniDocBench, Mac, document mode, against the
NakaNino run without the rules:

| Type | Pages | Before | After | Page-points (even / odd) | Pages up / down |
|---|---|---|---|---|---|
| Exam paper | 37 | 0.9673 | 0.9734 | +0.22 (0.11 / 0.11) | 25 / 0 |
| Book | 37 | 0.9454 | 0.9486 | +0.12 (0.05 / 0.06) | 12 / 0 |
| Academic paper | 37 | 0.9600 | 0.9610 | +0.04 (0.02 / 0.01) | 5 / 2 |

That baseline is from another machine. On NakaNino, all four sets against
the run without the rules (all / even / odd):

| Set | Before | After | Page-points | Pages up / down |
|---|---|---|---|---|
| 85 originals | 0.9614 (0.9561/0.9666) | 0.9625 (0.9578/0.9670) | +0.09 | 7 / 2 |
| 175 held-out | 0.9542 (0.9503/0.9582) | 0.9558 (0.9519/0.9596) | +0.27 | 23 / 2 |
| DocParsingBench, 379 | 0.9198 (0.9169/0.9228) | 0.9198 (0.9169/0.9226) | -0.03 | 2 / 6 |
| ParseBench, 461 | 0.8979 (0.8936/0.9021) | 0.8979 (0.8937/0.9021) | +0.01 | 1 / 0 |

At the site's page counts: 0.36 x 755/260 - 0.03 + 0.01 = +1.03
page-points. The threshold of 8 formulas was not varied in the pipeline; on
saved Markdown, thresholds from 2 to 25 formula spans gave the same gain
within 0.1.

## 2026-12-11, GB10 (not run on the machine)

Nobody with a GB10 has run `snow-ocr install-cuda`. Benchmars ran snow-ocr
1.0.0 on the CPU, and 1.0.0 has no CUDA build for ARM64. From public pages:

| Fact | Source |
|---|---|
| The GB10 has compute capability 12.1 (the build's `CMAKE_CUDA_ARCHITECTURES=121`) | [NVIDIA forum](https://forums.developer.nvidia.com/t/dgx-spark-gb10-cuda-compute-capability/342864) |
| DGX Spark's stack: CUDA 13.0, an R580 driver, Ubuntu 24.04 | [NVIDIA porting guide](https://docs.nvidia.com/dgx/dgx-spark-porting-guide/latest/porting/software-requirements.html) |
| ONNX Runtime has no ARM64 CUDA build; a user's build of 1.24.4 with CUDA 13.0, cuDNN 9.20 and architecture 121 works on the machine. cuDNN "must be installed separately": `sudo apt install libcudnn9-cuda-13` | [NVIDIA forum](https://forums.developer.nvidia.com/t/onnx-runtime-gpu-inference-on-dgx-spark-gx10-build-guide-and-prebuilt-binaries/366157) |
| Batch OCR with ONNX Runtime and 2 worker processes failed on drivers 580.95.05 and 580.126.09 ("CUDNN_FE failure 11" in Conv, "CUBLAS_STATUS_INTERNAL_ERROR" in MatMul, then a fall-back to the CPU); 580.142 and 580.173.02 (DGX OS 7.5.0) ran clean. One user's report | [NVIDIA forum](https://forums.developer.nvidia.com/t/gb10-dgx-spark-cudnn-fe-failure-11-and-cublas-status-internal-error-under-batch-load-fixed-by-driver-580-173/380948) |
| `nvidia-smi` shows "Memory-Usage: Not Supported" on the machine (handled since 1.0.1) | [NVIDIA known issues](https://docs.nvidia.com/dgx/dgx-spark/known-issues.html) |

The build recipe is the same as the one reported to work (ONNX Runtime
1.31.1 here). What the sources do not settle: whether the CUDA 13 runtime
libraries are on the loader's path on a stock machine, and how the
int8-backbone layout model runs there (the forum guide says int8 models
have no CUDA kernels for this GPU; on x64 such nodes run on the CPU).

So `install-cuda` now ends with checks (`src/device/cuda-arm64.ts`): `ldd`
on the CUDA provider library, with the apt command for what is missing
(`cuda-libraries-13-0` and `libcudnn9-cuda-13` exist in NVIDIA's
ubuntu2404/sbsa repository); a note for a driver older than 580.142; and a
145-byte convolution model run on the GPU in a new process. With a GPU and
a failed check it exits with the cause. A second run skips the download.
The Linux ARM64 path of the checks has run on no machine yet: the CI job
(no GPU) is its first test.

## 2026-12-11, decisions and the clean test set

Decided (the user takes the recommendation): headers, footers and page
numbers stay out of the Markdown again (-1.30 page-points when printed, see
the correction above); the dollar-sign rule for tables stays; the other 494
English OmniDocBench pages are fetched (476 MiB, opendatalab/OmniDocBench).

`bun bench/make-page-sets.ts rest` split those 494 pages by seed 20261211,
per source type, before any image was fetched (commit 8fb0598):
`odb-dev.en.json` has 249 pages to look at, `odb-final.en.json` has 245
pages to score once per release candidate. Pages per type, development /
final: academic papers 85 / 84, books 47 / 47, slides 42 / 41, magazines
24 / 23, exam papers 23 / 22, newspapers 20 / 20, textbooks 8 / 8.

## 2026-12-11, the development half: 249 OmniDocBench pages nobody tuned on

`odb-dev.en.json`, NakaNino, document mode, 5 workers. 244 of its pages have
reference words; the site gives a page without them no word F1, and its
OmniDocBench score (0.9425) is the mean over the 747 pages that have them.

### Release 1.0.0 against the build with every rule above

The 1.0.0 source (commit 7aa607f, with ppu-indra-ocr 0.3.2) read the same
pages: 0.9405. The build with every rule above: 0.9405. 46 pages up (+1.25
page-points), 13 down (-1.25).

| Likely cause (route and dollar-sign count before and after) | Pages | Changed | Page-points | Up / down |
|---|---|---|---|---|
| Fused in both, more math signs: the math-token rule | 37 | 37 | +0.25 | 22 / 6 |
| Fused in both, fewer signs: table dollar signs, confidence floor | 2 | 2 | +0.04 | 1 / 1 |
| Fused in both, same sign count: confidence floor and others | 96 | 17 | +0.02 | 5 / 2 |
| Indra's route in both | 66 | 0 | 0 | 0 / 0 |
| Indra's route before, fused now: the table rule | 43 | 36 | -0.30 | 18 / 4 |

One page holds -0.997 of the table rule's -0.30 (next section). Without it
the rules gain 1.0 page-point on 244 pages, 0.0041 a page; on the 260 local
pages, where the rules were found, they gain 2.54, 0.0098 a page.

The site's per-type scores say the same: its mean times the pages with
reference words, less the 1.0.0-like runs on the 260 local pages, gives
1.0.0 a mean of 0.9396 on the 487 other pages. So the projections of the
sections above, which gave unseen pages the local gain, were too high: the
one for headers left out said 0.9353 and should have said 0.9341 (this
method, same runs).

The math-token rule on its losing pages: chemistry and physics text, where
`C`, `H`, `N` and `J` are elements and units (`J = 7.2 Hz` became
`$J = 7.2$ Hz`; one page lost 57 reference words). Lone capitals as math
are still a gain on the half: +0.13 (books +0.15, exam papers -0.01,
academic papers -0.02), from the pages scored with those capitals printed
as text.

### Pages Indra reads as turned (adopted)

`scihub_s00381-021-05138-3.pdf_3`: a table set sideways, with the journal
name upright at the top. Indra reads the page as lying a quarter turn and
reads the table (quick mode: 0.997). The table rule sent the page to Paddle
as given, and Paddle's page orientation classifier called it upright: the
table came back as cells of stray letters (0.000). Given the same page
turned upright, the classifier called it sideways (0.000 again).

So `turnedByIndra` (`src/read/sideways.ts`): in document mode, a page Indra
reads at rotation 90 or 270 is turned upright before any other step, and
Indra reads the turned page again. When that second reading says upright,
Paddle reads the page without its orientation step (`orientation: false`
for that call); when it does not, Paddle's classifier decides as before.

The 5 sideways-table pages of the half (Mac, 1 worker):

| Page | Quick mode | Before | Now |
|---|---|---|---|
| `scihub_s00381-021-05138-3.pdf_3` | 0.997 | 0.000 | 0.998 |
| `page-2deb83b3` | 0.682 | 0.854 | 0.811 |
| `page-cb30bac7` | 0.944 | 0.946 | 0.954 |
| `...s001280000131.pdf_5` | 0.793 | 0.798 | 0.798 |
| `page-1955f827` (no reference words) | | | |

Keeping such pages on Indra's route instead would score 0.14 less on the
other three. NakaNino, all sets (all / even / odd):

| Set | Before | Now | Page-points | Pages turned by the rule |
|---|---|---|---|---|
| Development half, 244 | 0.9405 (0.9438/0.9371) | 0.9444 (0.9439/0.9449) | +0.96 | 5 |
| 85 originals | 0.9623 | 0.9623 | 0 | 0 |
| 175 held-out | 0.9556 | 0.9556 | 0 | 0 |
| DocParsingBench, 379 | 0.9363 | 0.9363 | 0 | 0 |
| ParseBench, 461 | 0.8813 | 0.8813 | +0.03 | 1 (`orientedtex`) |
| 86 previews turned a quarter, either way | 0.9557 (0.9475/0.9637) | 0.9581 (0.9539/0.9621) | +0.20 | 86 |
| 126 sideways DocUNet photos | 0.8421 | 0.8480 | +0.74 | 126 |

On the five sets of pages given upright the rule turned 6 pages: the 5
sideways tables above and `pb text_ocr orientedtex`, a photograph with its
caption set sideways. On the turned previews Paddle's classifier had
turned every page itself, and the fusion then had no Indra lines to check
against (23 pages up, 14 down).

Page time: the turned previews 19.6 -> 24.4 pages per minute (summed page
time 1,250 -> 917 s: Paddle no longer reads a page it turned without
Indra's lines); the sideways photos 32.2 -> 27.9 (1,095 -> 1,307 s: one
more Indra reading before the page is flattened); the other sets within 1%.

The second reading is needed. On 19 turned pages (the 5 above and 14 of
the previews) it had the same lines, the same boxes to 0.0 px and the same
Markdown as the first, so a build without it was measured: the same scores
on the development half and the sideways photos, at their old speed, but
the turned previews 0.9581 -> 0.9502. On `page-c7771a62` (a page of number
tables) Indra named the quarter turn the wrong way round: its first reading
has mean confidence 0.752 and no readable line, and its reading of the
page it turned says rotation 180 at 0.932. With the second reading Paddle's
classifier then turns that page.

The stage table said Paddle's classifier was right on 99.4% of 344 turned
pages and Indra on 91.9%. 25 of Indra's 28 errors there were turned pages it
called upright, which this rule leaves to the classifier as before.

### Where the half loses (14.5 page-points before the rule above)

The 13 worst pages hold 45%. Kinds, with page-points lost:

- The reference lost text to the scorer's dollar-sign pairs: The Economist,
  where one `\$` pairs with the first sign of `$60\%$` 3,163 characters
  later (`2023.11.18_page_071` 0.33, `2023.12.02_page_062` 0.26,
  `2024.02.24_page_076` 0.57: a table with 60 signs). Unlimited-OCR-2
  writes `60%` and a bare `$` too (224 plain percent signs against 5
  written `\%` on the site's 150 sample pages), so it loses the same words.
- The reference lost text to the scorer's tag rule: `scihub_jp.2017.29.pdf_0`
  (0.49) has `<0.001` and, 3,864 characters later, `scores >`; everything
  between counts as a tag, 550 of its 862 words. Of the 1,344 local pages 4
  lose 30 words or more this way (843 words). snow-ocr writes `&lt;`, which
  a Markdown reader needs before a letter, so it does not lose the same
  words.
- snow-ocr's own signs pair: `Chicago Tribune_0801 page_019` (0.81; 7
  literal signs, the first in a market chart the reference leaves out, so
  23,000 characters of the page fall between two signs),
  `yanbaopptmerge_e60b...pdf_159` (0.18).
- Chart and screenshot text on slides: `PPT_session 10_page_023` (0.74, a
  bar chart with its data table), `PPT_CalculusReview_page_009` (0.60, a
  legend of number ranges), `PPT_B14_Claeys..._page_010` (0.46, Indra's
  route).
- Print with wide letter spacing in a table: `page-ab4f331b` (0.31; `30`
  read as `3 0`).
- A reference of 3 to 13 words (two textbook covers, 0.33 and 0.14).

### Measured on the half and the local sets, not adopted

- Literal dollar signs that pair across a blank line or a table, not
  printed: development half -0.17, held-out -1.02, originals -0.65,
  DocParsingBench -1.36, ParseBench +1.65. Every literal sign not printed:
  -0.33, -1.08, -0.67, -1.75, +1.50. The references of OmniDocBench and
  DocParsingBench pair the same signs, so printing them matches more often
  than not. The signs stay.
- The scorer with an escaped `\$` read as a literal sign, on snow-ocr's
  pages: development half +0.79, held-out +0.21, originals +0.66,
  DocParsingBench -1.75, ParseBench +1.50. With inline math also kept
  within one line: +1.84, +0.33, +0.82, -0.23, +1.50. On the site's 146
  sample pages with both outputs, the second repair moves snow-ocr 1.0.0
  from 0.9298 to 0.9384 and Unlimited-OCR-2 from 0.9207 to 0.9294: both
  gain 0.009, and the order does not change.
- Text of figures with running text (the figure rule leaves out a
  worksheet box of 218 words on `dpb education_english_00082`, 0.989 ->
  0.486): 100 words or more -0.12, -0.67, 0, -0.13, -0.30; 60 words at 8
  words a line -0.12, -0.71, 0, +0.19, 0. Printing every figure's text:
  -2.09, -2.09, -0.88, -10.34, +0.63.
- Text without a word of 3 letters beside a figure that is left out (chart
  legends): +0.67 (one page holds 0.60), -0.01, +0.28, 0. One page is not a
  basis.
- Lines both engines read below confidence 0.8 (`simulate-drop.ts`, fused
  pages): OmniDocBench +0.15 on 260 pages (0.15 / 0.00 by half),
  DocParsingBench +0.07, ParseBench +0.23.

### The projection, corrected

Per document type, from the site's score of snow-ocr 1.0.0:

- ParseBench and DocParsingBench: the change on the local pages of the type
  (a 1.0.0-like run against the newest), times the site's page count.
- OmniDocBench: the measured change on the 260 local pages, plus the
  measured change on the development half, plus the development half's
  change per page of that type for the final half, which stays unread.

| | Page-points | Site score |
|---|---|---|
| snow-ocr 1.0.0, published | | 0.9238 |
| OmniDocBench | +4.47 | |
| ParseBench | +1.13 | |
| DocParsingBench | +12.55 | |
| This build, projected | +18.14 (16.76 on pages read here, 1.39 assumed) | 0.9354 |
| Unlimited-OCR-2, published | | 0.9377 |

The build is 3.5 page-points short (0.0022). By type, in page-points
against Unlimited-OCR-2: scanned pages -3.9, slides -2.4, simple text -1.7,
books -1.5, textbooks -1.2, miscellaneous -0.8, handwriting -0.7; SOPs +3.3,
financial reports +3.0, newspapers +1.5, financial research +1.3.

On scanned pages no engine on the site but Unlimited-OCR-2 passes 0.88
(Indra 0.8780, Paddle medium in document mode 0.7947, Unlimited-OCR-2
0.9160), so that gap is in the recognizers, not in a rule.

Pages per minute on the development half, 5 workers of 2 threads: release
1.0.0 42.2, this build 37.4 to 37.8 (the table rule sends 43 more pages to
Paddle).

### Photos, release 1.0.0 against this build

The 130 DocUNet photos, NakaNino: release 1.0.0 0.8547, this build 0.8512
(7 pages up, 14 down), against the references of 2026-12-08 (an earlier
build's reading of the flat scans). One page holds -0.22 of the -0.46
page-points: a receipt whose table lost its odd dollar sign, so the next
sign pairs differently than in the old reading. Against this build's own
reading of the 65 flat scans: 0.8544 and 0.8521, -0.30 page-points (13 up,
10 down), all on pages fused by both. This build with the confidence floor
off: 0.8533. So the floor holds -0.16 of the -0.30 (8 pages up, 8 down;
four blurred photos lose 0.30 together), and the other rules -0.14. The
floor stays: it gains 0.74 on the ParseBench pages.

Quick mode with this build: DocParsingBench 0.8925 at 133 pages per minute,
ParseBench 0.8821 at 175.

## 2026-12-12, text blocks with few lines (adopted)

`src/read/sparse-block.ts`. Indra's detector reads the whole page at a long
side of 1,024 px. On the ParseBench scan `text_ocr__skewmac` (1,700 x 2,200
px) it finds one of a typewritten paragraph's seven lines, which run at a
slight tilt, and that line reads as `oueve`: recall 0.22, word F1 0.344. At
1,536 px the detector finds the same one line, at 2,048 px all seven. Paddle's
layout still marks the paragraph as one text block, 300 px tall with a line
over 0.34 of its height. In the block's crop (1,426 x 320 px, 1.5 times
larger in the detector's input than on the whole page) Indra reads all seven
lines at confidence 0.97 to 0.99, in 225 ms on the Mac.

The rule, on pages that go through Paddle: a text block at least 3 median
line heights tall, whose lines (and the lines and tables of other blocks
inside its box) cover 45% of its height or less, is read again by Indra as a
crop with a 10 px margin. The second reading replaces the block's lines when
it has 2 or more lines at confidence 0.90 or more, and those hold at least 20
letters and digits and twice what the block had. A crop line that another
block already prints is left out, and so is a line under confidence 0.5.

Simulated on the saved runs of 2026-12-11 (`r5-*`, NakaNino), crops read on
the Mac: 853 fused pages, page-points and pages changed.

| Lines cover at most | Letters, times the block's | ParseBench | DocParsingBench | Development half |
|---|---|---|---|---|
| 0.30 | 2 | +0.03 (1) | 0 | 0 |
| 0.45 | 2 | +0.47 (2) | 0 | 0 |
| 0.60 | 2 | +0.47 (2) | 0 | 0 |
| 0.60 | 1.3 | +0.48 (3) | 0.00 (1) | +0.03 (1) |
| 0.75, blocks from 2 line heights | 2 | +0.50 (2) | +0.01 (1) | -0.20 (1) |

At 0.30 `skewmac` (cover 0.34) is not read again. At 0.75 a slide's formula
block is read as text (`PPT_fundamental_theorem_of_calculus___page_013`,
0.933 to 0.737). The first form of the test counted only the block's own
lines; layout boxes overlap, so it read two blocks again whose text other
blocks already print, and both pages lost (`3cf` -0.041, `98-31231` -0.025).

The code as committed, document mode on the Mac, 2 workers, on the 43 pages
of the five sets that have such a block (49 blocks), against the same pages
in the NakaNino runs:

| Set | Pages with a sparse block | Pages changed | Page-points |
|---|---|---|---|
| ParseBench, 157 fused | 17 | 2 | +0.48 |
| DocParsingBench, 320 fused | 12 | 0 | 0 |
| Development half, 183 fused | 6 | 0 | 0 |
| 175 held-out, 127 fused | 5 | 0 | 0 |
| 85 originals, 66 fused | 3 | 0 | 0 |

`skewmac` 0.344 to 0.776 (recall 0.22 to 0.72) and `scanbook` 0.768 to 0.813
(a footnote block: one line found on the page, 11 in the crop). Two ParseBench pages differ
by -0.005 and -0.001 from the NakaNino run; they read the same on the Mac
with the step off, so that is the machine. The step took 9.3 s of the 43
pages' 158.6 s (5.8%, 216 ms a page); 43 of 853 fused pages have such a
block, so it is about 0.3% of the fused pages' time. The gain rests on two pages of one set, as the dense-print
rule rests on `protest`: it is a repair of one kind of miss, not a general
gain. Neither page is among the site's 40 ParseBench sample pages, and the
site scores 102 of the 112 local scans, so the gain on the site is unknown.
A seeded random sample of 90 fused pages (30 each from the development
half, ParseBench and DocParsingBench; Mac) read with this step changes no
page other than `scanbook` by more than 0.005 against the NakaNino runs
(`mcdo` +0.010, a flattened photo, and `cramer` -0.005 also differ between
the two machines with the step off).

Not covered: a block with no line of any block in it is found too, but a
paragraph that the layout does not mark is not; and a page that Indra reads
alone has no layout, so the step does not run there. No repository test
drives `readPage` through the step, because no page in the repository has
such a block; the tests give the step a real paragraph of the sample page
with one unreadable line in it.

## 2026-12-12, what is left of the gap

The projection of 2026-12-11 is 0.9354 against Unlimited-OCR-2's 0.9377, 3.5
page-points short. This section splits what is left into a part that is a
reference convention, a part that is the recognizers, and a part that rules
can reach. All numbers come from the saved runs (`r5-*`, `d1-*`, `f1-*`) and
from short reads on the Mac. No build read a page of the final half. One
script's filter for the final half matched no page at first, so it printed
one set of means over the site's published outputs on its 73 OmniDocBench
sample pages, 24 of which are in the final half; no page, word or per-page
score of them was shown. The figures below are computed without those 24.

### ParseBench: headers and footers by document type

Headers, footers and page numbers printed (`f1-pb`) against left out
(`d1-pb`), per document type, times the site's page count:

| Type | Site pages | Behind Unlimited-OCR-2 (projection) | Headers printed | Left |
|---|---|---|---|---|
| Scanned pages | 102 | -3.9 | +1.45 | -2.45 |
| Simple text | 167 | -1.7 | +1.58 | -0.1 |
| Miscellaneous | 30 | -0.8 | +0.81 | 0.0 |
| Handwriting | 8 | -0.7 | +0.02 | -0.7 |
| Multiple columns | 91 | +0.1 | +0.56 | |
| All types (the 2 sparse pages left out) | | | +4.52 | |

So 4.5 of ParseBench's 6.9 page-points are the header convention, and about
3.2 (scans 2.45, handwriting 0.7) are reading.

Per left-out header or footer block, the share of its words that the
reference misses (`r5-pb`, `r5-dpb`):

| Words in the block | ParseBench: blocks, share | DocParsingBench: blocks, share |
|---|---|---|
| 1 to 2 | 342, 0.70 | 404, 0.02 |
| 3 to 5 | 200, 0.79 | 234, 0.04 |
| 6 to 10 | 139, 0.87 | 152, 0.06 |
| 11 to 20 | 62, 0.90 | 69, 0.04 |
| 21 or more | 24, 0.90 | 12, 0.32 |
| Top half of the page | 378, 0.86 | 401, 0.05 |
| Bottom half | 389, 0.84 | 470, 0.10 |
| All | 767 blocks, 4,144 words, 0.85 | 871 blocks, 3,880 words, 0.07 |

ParseBench counts these blocks at every size and place and DocParsingBench
at none, so no block rule separates them; only a rule that tells the two
datasets apart does (the small-print and page-size rules of 2026-12-11,
+2.98 and +3.82 page-points). At +3.82 the projection is 0.9354 + 3.82 /
1,565 = 0.9378 against 0.9377: a tie, from a rule fitted to one dataset.
Not adopted.

### ParseBench references hold no one-character words

The ParseBench references are the `bag_of_word` of ParseBench's
`missing_word_percent` rule (`bench/make-page-sets.ts`), a check of recall.
The bags hold no word of one character: 0 of 208,203 reference words on the
461 local pages, and 0 of 16,177 on the site's 40 ParseBench sample pages.
DocParsingBench and OmniDocBench references hold them (6% to 7% of the
words). The site's scorer counts every output word, so on a ParseBench page
each `a`, `I`, digit and list number is an extra word: 17,897 of snow-ocr's
218,569 output words there (8.2%), which is 17,897 of its 25,479 extra
words. Most frequent: `a` 3,110, `s` 991 (from `'s`), `1` 865, `2` 617.

On the site's 40 ParseBench sample pages, each model as published and with
one-character words taken out of its output:

| Model | One-character output words | As published | Without them |
|---|---|---|---|
| snow-ocr 1.0.0 | 7.6% | 0.9125 | 0.9492 |
| Unlimited-OCR-2 | 7.5% | 0.9222 | 0.9597 |
| Indra | 7.6% | 0.9134 | 0.9507 |
| PaddleOCR Document (v6 small) | 8.0% | 0.9000 | 0.9392 |

Every model loses about 0.037 on these pages, so the order does not change;
it caps a correct reading near 0.96, which is where the best models stand on
simple text (0.9592 and 0.9492 on the site). snow-ocr prints these words. A
rule that leaves them out only where the reference lacks them would tell the
datasets apart; leaving them out everywhere costs the sample's OmniDocBench
pages 0.0348 a page (0.9568 to 0.9220 on the 47 scored sample pages outside
the final half) and its DocParsingBench pages 0.0219 (0.8958 to 0.8739).
This is a fact for Benchmars: taking one-character words out of the outputs
on the ParseBench pages would repair it.

### OmniDocBench: where the 504 local pages lose

`r5-orig`, `r5-heldout`, `r5-dev`: 504 scored pages, 24.5 page-points lost.

| Type | Pages | F1 | Precision | Recall | Page-points lost |
|---|---|---|---|---|---|
| Slides | 77 | 0.9309 | 0.9209 | 0.9723 | 5.32 |
| Academic paper | 121 | 0.9608 | 0.9508 | 0.9789 | 4.74 |
| Book | 83 | 0.9499 | 0.9441 | 0.9663 | 4.16 |
| Magazine | 61 | 0.9420 | 0.9237 | 0.9754 | 3.54 |
| Newspaper | 57 | 0.9500 | 0.9616 | 0.9483 | 2.85 |
| Textbook | 44 | 0.9490 | 0.9548 | 0.9526 | 2.24 |
| Exam paper | 60 | 0.9720 | 0.9621 | 0.9836 | 1.68 |

Page-points a perfect rule would gain, by cause (extra words by the
annotated region they were printed in; the cells overlap on a page):

- Regions the reference masks (`table_mask`, `text_mask`): 3.3 (slides 2.6).
- Extra words in magazine prose, mostly the scorer's dollar-sign pairs: 1.3.
- Text blocks on fused pages: slides 1.08 (67 words on 21 pages: letters of
  formulas on calculus and algebra slides, and the reference's literal `\t`
  as a missing `t`), books 0.98, exam papers 0.93, academic papers 0.72.
- Tables: academic papers 1.08 (13 pages), one magazine page 0.50.
- Figure text: 0.9, of it 0.3 on pages Indra reads alone.
- Display formulas printed as text: 0.6.
- Missing words in text blocks where text was printed: newspapers 1.4,
  books 0.7, academic papers 0.6, exam papers 0.5.
- Missing words in textbook titles: 0.58 on 19 pages, 41 words; they are
  the section letters `A` to `D` that the primary-school English books print
  in coloured discs, which neither detector finds.

The parts that are a convention or the reference's own text (masks, dollar
pairs, `\t`) are about 5 of the 24.5. The rest is split over causes of 0.5 to
1 page-point each on 504 pages; rules found on read pages gave 0.4 of their
gain on unread pages (2026-12-11). Rules cannot close 3.5 page-points here.

### DocParsingBench: extra words in datasheet tables

The 94 manufacturing SOP pages lose 10.4 page-points, at precision 0.849 and
recall 0.965; on the 90 of them read at twice their size, 2,921 of 4,175
extra words are printed in tables. Three
causes, by reading the worst pages: the reference tables hold reading errors
of their own (`TI090` for the printed `T1090`, `Teat Condition`, `Clock
Imput High Vollage`); they write symbols and conditions as LaTeX (`$V_{CC}=5[V]
\text{ to } MAX(*5)$`), which the scorer removes; and ordering-code diagrams
and charts are a picture in the reference (`<img src=image_url>`) and a
table or text in the reading. Emptying table cells with a degree sign, an
equals sign or a symbol pattern gains 0.47 on the SOPs and 0.34 on the
development half, 0 on the other sets. Of the reference's own cells with a
degree sign 42 are math and 137 are plain. Not adopted.

### Every page through Paddle: a check on 26 pages

The route sends 502 of the 1,344 local pages to Indra alone; they hold 29.9
of the loss (ParseBench 23.4, OmniDocBench 5.2, DocParsingBench 1.4). With
the route off (`indraIsEnough` false; the Mac, 2 workers), on the 18
Indra-route pages that lose most and 8 picked by a hash:

| Set | Pages | Page-points | What changed |
|---|---|---|---|
| OmniDocBench | 9 | +0.61 | 3 pages up: chart and diagram text that the figure rule leaves out (`PPT_B14...page_010` 0.537 to 0.917) |
| DocParsingBench | 4 | -0.05 | a cover page's title, which the layout labels a header |
| ParseBench | 13 | +0.02 | 12 pages within 0.011; one page stays with Indra (a script Paddle cannot read) |

A fused page took 1.8 to 3.9 s against about 1.1 s with Indra alone. The run
of 2026-12-11 that fused every page predates the confidence floor and the
table route. The full sets on NakaNino are still to run; the 26 pages are
not a measure of the sets.

### Scans: the detector at three sizes, picked by sure text

Indra alone on the 112 scans with the detector at 1,024, 1,536 and 2,048 px
(the Mac; 67, 70 and 77 s for the set): 0.8655, 0.8606, 0.8642; the best
size per page, answer known, 0.8795. Taking the 2,048 px reading when it has
1.2 times the letters in lines of confidence 0.90 or more: 0.8727, +0.80
page-points on 3 pages (`protest` +0.60, which the dense-print rule already
reads; `scanbook` +0.11; `contrast` +0.08), no page down. It costs a second
whole-page reading of every page for +0.2 beyond the rules in place. Not
adopted.

### Every page through Paddle: a random sample

Seeded random samples of pages the route sends to Indra alone (Mac, both
versions on the Mac, 2 workers):

| Set | Indra-route pages sampled | Page-points | Pages up / down by 0.005 |
|---|---|---|---|
| Development half | 25 of 66 | +0.42 | 5 / 2 |
| 175 held-out | 20 of 48 | +0.04 | 4 / 0 |
| ParseBench | 60 of 304 | -0.26 | 3 / 4 |
| DocParsingBench | 25 of 64 | -0.03 | 4 / 6 |

At the site's page counts, with the local share of Indra-route pages
(OmniDocBench 134 of 504, ParseBench 304 of 461, DocParsingBench 64 of
379): OmniDocBench 0.451 / 45 x 201 = +2.0, ParseBench -0.262 / 60 x 277 =
-1.2, DocParsingBench -0.032 / 25 x 66 = -0.1; net about +0.7. One page
holds the OmniDocBench gain (`PPT_B14...page_010`, +0.38, chart text);
without it the net is about -1.0. The Indra-route pages read at about half
the speed (62 to 33 pages per minute on the development half's sample).
Not adopted; the NakaNino run of it is not needed.

## 2026-12-14, ppu-paddle-ocr 6.12.0 (adopted) and photos without flattening (rejected)

ppu-paddle-ocr 6.12.0 reads vertical Chinese and Japanese and short
vertical lines, and returns `detect()` boxes in reading order. snow-ocr
does not call `detect()`. NakaNino read seven sets with snow-ocr 1.1.0,
first with 6.11.0 (`r13-*`), then with 6.12.0 (`r14-*`):

| Set | Pages | F1, both versions | Output files that differ |
|---|---|---|---|
| ParseBench | 461 | 0.8823 | 0 |
| OmniDocBench development half | 249 | 0.9255 | 0 |
| DocParsingBench | 384 | 0.9241 | 0 |
| 175 held-out | 175 | 0.9556 | 0 |
| original 86 | 86 | 0.9511 | 0 |
| DocUNet photos | 130 | 0.8512 | 0 |
| DocUNet photos, turned | 126 | 0.8480 | 0 |

The output is the same, byte for byte, on all 1,611 pages. The second
run took less time (development half 2,649 s to 1,756 s), but Indra, which
did not change, also took less (1,136 s to 542 s). The machine was busier
during the first run, so the time difference is not from 6.12.0.

Photos without flattening (`r12-*-noflat`, an experiment switch that was
not committed): on the 130 photos the mean F1 falls from 0.8512 to 0.5835
(-34.8 page-points). The bend check flattens 112 of them. Only 9 of the
112 read as well without flattening; skipping those 9 would save 13 s of
905 s (1.4%). A missed photo costs about 0.34. A rule that skips
flattening is not worth it, and the bend signal pass was stopped.

## 2026-12-14, v6-medium recognizer on scans and handwriting (rejected)

The ParseBench scans (`text_ocr`, 112 pages) and handwriting (12 pages)
read on the Mac with Paddle's v6-medium recognition model in place of
v6-small (detection model and dictionary unchanged), against 1.1.0 on
NakaNino (`r14-pb`):

| Pages | Route | Pages | F1, v6-small | F1, v6-medium | Sum | Pages changed |
|---|---|---|---|---|---|---|
| Scans | fusion | 52 | 0.8168 | 0.8066 | -0.526 | 34 |
| Scans | Indra alone | 60 | 0.9176 | 0.9176 | 0.000 | 0 |
| Handwriting | fusion | 12 | 0.4800 | 0.4871 | +0.085 | 11 |

Net -0.44 page-points. The 60 Indra-route pages did not change, so the
machine adds no difference here and the 45 changed pages come from the
recognizer. The largest losses are on scans (`cert_of_assistanvce` -0.097,
`skewmac` -0.076, `skew` -0.073). Together with the detector sizes
(2026-12-12), neither a larger Paddle recognizer nor a larger Indra
detector input closes the scan gap.

Two more reads of the 64 fused scan and handwriting pages, against the
same `r14-pb`:

| Reader | Scans (52) | Sum | Handwriting (12) | Sum |
|---|---|---|---|---|
| 1.1.0 (v6-small recognizer, fused) | 0.8168 | | 0.4800 | |
| Indra alone (quick mode) | 0.8174 | +0.034 (17 up, 10 down) | 0.4561 | -0.287 |
| English-only recognizer (`v5-en-mobile` model and dictionary) | 0.7996 | -0.891 (4 up, 17 down) | 0.4453 | -0.416 |

Both engines stop near 0.82 on these scans, and no recognizer in
ppu-paddle-ocr does better than v6-small. The scan gap is a limit of the
engines available, not of the route or the model choice.

## 2026-12-14, where scan words go, and pages that print nothing (adopted)

The word errors of 1.1.0 (`r14-pb`) split by kind
(`scratchpad/scan/err-kinds.ts`, `missing-where.ts`; a missing reference
word with an extra output word within a quarter of its letters counts as a
misread):

| ParseBench pages | Reference words | Misread | Not printed, in no block | Not printed, held back as furniture | One-character extras (share of output) |
|---|---|---|---|---|---|
| Scans (112) | 44,468 | 3.0% | 13.8% (includes the misreads) | 1.7% | 7.9% |
| Handwriting (12) | 1,427 | 11.1% | 37.9% | 0.5% | 14.4% |
| Simple text (170) | 69,162 | 0.3% | 1.8% | 1.9% | 5.1% |
| Several columns (100) | 61,473 | | 2.9% | 1.3% | |

The scan loss is mostly text that no block holds, not misread text. This
corrects the 12-12 triage, which put it on the recognizers. The worst
scans by unread words: `paper8col` 3,004 of 7,020, `012-25` 397 of 681,
`lowq` 383 of 1,103, `zaposlitve` 325 of 1,888, `scanbook` 254 of 1,001.

The local image `text_multicolumns__2col.jpg` is white in every pixel, so
its 0.000 is a defect of the local copy, not of the reader.

Pages that print nothing: covers and blank chapter pages whose only text
is headers, footers or figure text printed no words (`ikea`, `blank`).
Now such a page prints that text (`withHeldBackText`, src/page/markdown.ts).
Simulated on the saved pages of all five sets by the number of words the
page prints:

| Fires below | ParseBench | Development half | DocParsingBench | Held-out | Originals |
|---|---|---|---|---|---|
| 1 word | 2 pages, +1.684 | 0 | 0 | 0 | 0 |
| 5 words | 3, +2.518 | 1, -0.208 | 1, -0.964 | 0 | 0 |
| 20 words | 5, +2.687 | 4, -0.302 | 2, -1.703 | 4, -0.011 | 3, -0.517 |

Adopted at 1 word only. The real reader on the Mac: `ikea` 0.000 to 0.947,
`blank` 0.000 to 0.737; `guide` prints a page number, so it does not fire.

## 2026-12-14, correction: where scan words go

The section above says the scan loss is "mostly text that no block holds".
That is wrong. Model B's review (`bench/reviews/model-b-feedback.md`) splits
the 6,971 missing words on the 112 ParseBench scans four ways (F1 gain when
that part alone is repaired):

| Part | Words | Share of reference | Page-points |
|---|---|---|---|
| Printed, then removed by the scorer's `$...$` rule | 2,434 (all on `paper8col`) | 5.5% | 0.23 |
| Held back as furniture | 773 | 1.7% | 1.59 |
| Misread (a quarter of the letters, up to pairing by count) | 952 to 1,938 | 2.1% to 4.4% | 2.02 to 4.03 |
| No output word to pair with | 1,826 to 2,812 | 4.1% to 6.3% | 2.77 to 3.86 |

On `paper8col` Indra reads 7,715 words line by line for 7,020 reference
words; literal `$` signs pair across the page and the scorer keeps 4,411.
Misread and unread words are about the same size, so neither the 12-12
reading (recognizers) nor the 12-14 reading (detection) holds.

## 2026-12-14, equation numbers (adopted) and mid-page furniture (rejected)

Paddle's layout reads an equation number, "(3.62)", as its own region beside
the formula, and it printed as a stray paragraph. Now fusion moves a number
on a formula's rows into that formula as `\tag{}` (`tagEquationNumbers`,
src/fusion/equation-numbers.ts). A formula with two numbers, or with a tag
already, keeps them as text. Scored on the saved fused pages with the real
function (every saved page reproduces byte for byte before the change):

| Set | Pages changed | Up | Down | Page-points |
|---|---|---|---|---|
| DocParsingBench | 25 | 19 | 0 | +0.200 |
| Development half | 29 | 13 | 12 | +0.050 |
| Held-out | 16 | 5 | 8 | -0.027 |
| Originals | 6 | 2 | 2 | -0.007 |
| ParseBench | 0 | | | 0 |

At Benchmars' page counts: +0.20 x 390/379 + (0.050 - 0.027 - 0.007) x
747/504 = +0.206 + 0.024 = +0.23. OmniDocBench's references are mixed
(slides of `PPT_ch7` keep the number as text); DocParsingBench's keep it in
the formula.

Mid-page furniture (Model B's proposal 2): print a furniture block outside
the top and bottom 10% of the page. Simulated on saved pages: ParseBench
+0.34 (26 up, 1 down), DocParsingBench +0.27 (9 up, 41 down), development
half +0.06, held-out -0.01. Rejected: the halves disagree in sign, and
DocParsingBench's sum comes from 9 pages against 41 that lose.

## 2026-12-14, glued and split words (rejected)

Glued words (two reference words printed as one) are worth +1.75 if all
are repaired, and split words (one reference word printed as two) +1.48
(Model B's count on the saved runs). Three rules, simulated on the saved
Markdown of all five sets, in page-points at Benchmars' page counts:

| Rule | ParseBench | DocParsingBench | Development half | Held-out | Originals | Site |
|---|---|---|---|---|---|---|
| Join a word hyphenated across two blocks (`pri-` then `mary`) | +0.047 | -0.010 | +0.007 | -0.012 | -0.007 | +0.02 |
| Join an all-capitals word hyphenated at a line end (`AKU- MULÁTORY`) | +0.034 | -0.001 | -0.007 | -0.002 | +0.011 | +0.03 |
| Split 1-2 digits off names on a line with 3 or more (`Bijlsma16`) | +0.197 | -0.021 | -0.044 | -0.000 | -0.018 | +0.07 |

The references disagree with each other: OmniDocBench keeps a word split
across columns as two words, and OmniDocBench and DocParsingBench keep
author superscripts glued to the name. Most split words on the development
half are glued in the reference itself (`alinear`, `inuniversities`), so
no rule should copy them. The superscript rule's ParseBench gain is one
page (`norman`, +0.178).

## 2026-12-14, contrast normalization and line recovery on straightened scans (rejected)

Contrast (Model B's proposal 4), on the 20 ParseBench scans with the most
misread words and 3 clean scans, the 1.1.0 reader on the Mac. The image is
adjusted before both engines read it. Sum of F1 change against the same run
without adjustment:

| Variant | 20 scans | 3 clean scans |
|---|---|---|
| Stretch the 1st to 99th luminance percentile to full range | -0.091 | 0 |
| Gray, then stretch | -0.135 | 0 |
| Stretch, then gamma 1.5 (darker mid-tones) | -1.497 | 0 |

Most of these scans already span the full range, so the stretch changes
little; gamma breaks `mariage` (0.742 to 0.016) and `3rd`. The page named
`contrast` loses faint gray words between bold ones, which a global stretch
does not reach (0.665 to 0.669).

Line recovery: Model B measured Indra lines that no block covers on 168
pages read in one frame (+0.05 on scans, 0 on controls). The 11 scans the
reader straightened were left out, because Indra reads those again after
the turn. Run on them with the lines from the final frame (paragraphs for
lines of 0.5 confidence or more, with 2 or more letters or digits):

| Group | Pages | Sum | Up | Down |
|---|---|---|---|---|
| Straightened scans | 11 | +0.026 | 1 | 0 |
| ParseBench controls | 30 | 0 | 0 | 0 |
| DocParsingBench controls | 30 | -0.030 | 0 | 2 |
| Development-half controls | 30 | -0.009 | 0 | 2 |

`scanbook`'s missing footnotes are not in Indra's lines, so recovery cannot
print them; the gain is `impossible` alone (0.028 to 0.054).

## 2026-12-14, figures on pages Indra reads alone (adopted)

Indra's layout has no figure label, so on a page Indra reads alone it
prints a chart's ticks, legends and labels as body text. OmniDocBench's
references leave that text out. Model B's proposal 1: such a page goes to
fusion, where Paddle's layout finds the figure and its text is held back.

Now a page Indra reads well enough (`indraIsEnough`) first gets Paddle's
layout alone (`figureRegions`, src/engines/paddle.ts). It goes to fusion
when Indra's lines in image, chart or seal regions hold 5 words or more
(`figureHoldsText`, src/read/page-route.ts). Measured on the Mac on the 502
local pages that 1.1.0 read with Indra alone, each read as routed, forced
through fusion, and with the gate:

| Gate | Development half | Held-out | ParseBench | DocParsingBench | Originals | Site |
|---|---|---|---|---|---|---|
| Fuse every page | +0.49 | -0.70 | -0.44 | -0.20 | +0.01 | -0.89 |
| Held-back figure text, 1 word or more | +0.59 | +0.18 | +0.00 | -0.12 | 0 | +1.01 |
| 5 words or more (adopted) | +0.59 | +0.17 | +0.01 | -0.10 | 0 | +1.01 |
| 10 words or more | +0.53 | +0.16 | +0.03 | -0.05 | 0 | +0.99 |
| The real reader at 5 words | +0.585 (7 pages, 4 up 1 down) | +0.165 (4, 3 up 0 down) | -0.040 (8, 2 up 3 down) | -0.102 (7, 3 up 4 down) | 0 | +0.97 |

Site: development half, held-out and originals x 747/504, ParseBench x
420/461, DocParsingBench x 390/379. The real reader sent 26 pages to
fusion; each printed the same Markdown as the forced fusion, and the other
476 printed the same as before.

One slide (`PPT_B14_Claeys`, a monitor curve) holds +0.38 of the
development half's gain; without it the gate gives +0.46. Both halves
gain. DocParsingBench loses on four picture books, where the reference
counts the text in speech bubbles.

Time on the Mac's CPU: Paddle up to its layout takes about 480 ms of the
580 ms of a full assisted pass, so the gate stops there (by a throw from
the text-lines hook; ppu-paddle-ocr has no layout-only call). The 502
pages went from 994 to 1,520 ms on average (+52.9%). They are 15.6% of
all page time in the r14 runs, so the reader is about 0.156 x 0.529 =
8.3% slower in all.

## 2026-12-14, DocParsingBench precision and tables (rejected)

DocParsingBench loses 17.72 page-points to precision (words printed that
the reference and `reference_extra` lack) and 6.11 to recall. By category:
manufacturing datasheets 8.52, research papers 3.33, financial reports
1.50, legal 1.31, English textbooks 1.28. By the block that printed the
word: tables 6.81 (4,629 words on 132 pages), `other` text 3.59,
paragraphs 2.11, footnotes 1.41, page-size figures 1.26.

OmniDocBench and DocParsingBench put tables in `reference_extra`, so a
table's words count for precision only: a table never gains recall there,
and each word that does not match costs precision. ParseBench counts them.

- Leaving out a whole text role, simulated on the five sets at site
  counts: `other` -16.26, footnotes -19.81, captions -28.90.
- Dropping tables whose words are under 20% in the reference (an oracle):
  DocParsingBench +2.44, held-out +1.12, development half -0.59,
  ParseBench -1.08.
- Paddle's table structure score, saved in a run of the 287 local pages
  with tables: 551 of 563 tables score 0.9 or more, with the same share of
  words in the reference (0.88) as the rest. It predicts nothing.
- Dropping tables by their share of empty cells, at site counts: 30%
  -0.97, 50% +1.45, 70% +0.22. At 50% the gain is four pages
  (`sop_00086` +0.954, whose reference shows the table as an image; two
  held-out pages +0.653 and +0.473; `financial_report_00008` +0.180) and
  ParseBench loses -1.82 on all four of its pages (forms). Rejected: the
  sign changes with the threshold.

## 2026-12-14, the three changes together (`r15`, Mac)

`figure-gate` (empty pages print held-back text, equation numbers as
`\tag{}`, the figure gate) on all five local sets on the Mac CPU
(`OUT=nn/r15-<set> BLOCKS=1 GPU=0 bun bench/run-sdk.ts document`),
against 1.1.0 on NakaNino (`r14`). Pages are split into those a change
touched (an empty page that now prints, a `\tag{}`, or a page the gate
sent to fusion) and the rest, whose difference is the two machines:

| Set | Touched pages | Change | Expected from the separate tests | Untouched pages | Change |
|---|---|---|---|---|---|
| Development half | 36 | +0.64 | +0.635 | 208 | +0.00 |
| Held-out | 21 | +0.14 | +0.138 | 154 | +0.00 |
| Originals | 6 | -0.01 | -0.007 | 79 | +0.00 |
| DocParsingBench | 32 | +0.10 | +0.098 | 347 | -0.08 |
| ParseBench | 10 | +1.64 | +1.644 | 451 | +0.02 |

At Benchmars' page counts: touched +2.74, machines -0.06. The separate
tests added up to +2.73. Page times are not compared: r14 ran on
NakaNino. The gate's own cost on the Mac is in "Figures on pages Indra
reads alone" (+8.3% in all).

## 2026-12-14, the figure gate on pages it was not designed on

Model B designed the figure gate on the 12-12 random samples of
Indra-route pages (`bench/data/smp-i-*.json`, 130 of the 502). Split of
the real gated reader's result (bench/out/figgate/score-gated-split.ts):

| Pages | Development half | Held-out | ParseBench | DocParsingBench | Site |
|---|---|---|---|---|---|
| The 130 sample pages | +0.412 (4 fused, 2 up 1 down) | +0.007 (1, 1 up) | -0.048 (3, 0 up 2 down) | -0.024 (4, 2 up 2 down) | +0.55 |
| The other 372 pages | +0.173 (3, 2 up 0 down) | +0.158 (3, 2 up 0 down) | +0.009 (5, 2 up 1 down) | -0.078 (3, 1 up 2 down) | +0.42 |

On the 372 pages it gains 0.42 / 372 = 0.0011 page-points a page; over
all 502 pages that rate gives 0.0011 x 502 = +0.57, against +0.97 measured
on all of them. OmniDocBench gains on both parts, 4 pages up and 0 down
outside the samples. The 5-word threshold was chosen on all 502 pages, but
the gain moved by 0.08 from 1 to 10 words.

## 2026-12-15, relative confidence in fusion (rejected)

Model A's proposal 6: a line of one segment takes Indra's reading when
Indra is more sure of it than Paddle, not only when Paddle is under the
0.9 floor. Model B's 184 fused pages (64 ParseBench scans and handwriting,
120 controls), each read with three rules on the Mac (bench/out/conf),
against the floor:

| Rule | Scans | ParseBench controls | DocParsingBench | Development half | Held-out |
|---|---|---|---|---|---|
| Paddle under Indra's confidence | -0.260 (6 up, 12 down) | 0 | +0.007 | -0.009 | -0.009 |
| Floor, or Paddle 0.05 under Indra | +0.001 | 0 | 0 | 0 | 0 |

The floor stays. Paddle's and Indra's confidences are not on one scale:
Indra is often sure of a wrong reading on a degraded scan.

## 2026-12-15, Paddle's own line detector in fusion (rejected)

Fusion gives Paddle Indra's line boxes. On the scan `contrast`, Paddle's
own detector and recognizer read 84 of the 166 reference words the r15
Markdown misses (faint gray words between bold ones), but on `scanbook` 3
of 252 and on `zaposlitve` 29 of 335. Model B's 184 fused pages, read on
the Mac with Indra's boxes and with Paddle's detector (bench/out/dbnet):

| Variant | Scans (64) | ParseBench (30) | DocParsingBench (30) | Development half (27) | Held-out (30) |
|---|---|---|---|---|---|
| Paddle's own detector | -1.781 (18 up, 40 down) | -0.554 | -0.228 | +0.070 | -0.415 |
| Indra's boxes, plus the words only Paddle's detector printed (estimate) | -0.703 (14 up, 41 down) | -0.511 | -0.332 | -0.348 | -0.177 |

Indra's boxes stay. The words Paddle's detector adds are mostly misreads.
This also settles Model A's proposal 5.

## 2026-12-15, one-character words (not adopted)

ParseBench's references hold no one-character word, so each one we print
there is an extra word; the other sets count them. Simulated on r15 at
word level, at site counts:

| Leave out one-character words that are | ParseBench | DocParsingBench | Development half | Held-out | Originals | Site |
|---|---|---|---|---|---|---|
| Latin letters except a and i | +5.09 | -4.17 | -1.63 | -1.40 | -0.62 | -5.06 |
| Latin letters | +8.60 | -7.57 | -3.97 | -3.39 | -1.61 | -13.24 |
| Digits | +4.90 | -4.63 | -2.84 | -1.96 | -1.13 | -9.10 |
| Neither Latin, digit nor CJK | +3.52 (33 up, 0 down) | +0.03 | +0.06 | +0.04 | +0.01 | +3.39 |

The last row gains on every set but is not adopted. ParseBench's part is
Indic text (Sinhala, Bengali, Gujarati, Telugu, Malayalam, Khmer): the
scorer's words are runs of letters and digits, and a vowel sign is
neither, so each word of those scripts falls apart into one-letter pieces
that no reference holds. The rest is the French word "à" (82 times on 13
pages). Leaving them out of the Markdown would delete parts of words that
were read correctly, so the output would be wrong for its readers.

## 2026-12-15, the worst pages of r15 (no reader bug found)

The 1,344 scored pages of r15 lose 107.9 page-points at site counts. The
largest single-page losses, and their causes:

| Page | F1 | Cause |
|---|---|---|
| dev `newspaper_Chicago Tribune_0801..._page_019` | 0.192 | The blocks hold the page; the scorer's `$...$` rule removes the text between prices ("$2,656.70") across lines, so the Markdown scores 251 words for 1,248 |
| heldout and dev `PPT_session 10_page_022`, `_023` | 0.222, 0.262 | Tables whose words the reference keeps only in `reference_extra` (see "DocParsingBench precision and tables") |
| heldout `page-1f9a7efa-...` | 0.282 | The local image has a white box over the form's body; the reference reads text the image does not show |
| dpb `sop_00086` | 0.046 | The reference shows the table as an image (2 words) |
| dpb `education_math_00055` | 0.074 | The reference is LaTeX, which the scorer removes (3 words left); we print the arithmetic as text |
| pb `note`, `guide`, `2col`, `code`, `pwc`, `json` | 0 to 0.09 | Held-back text, a white local image, and references without code or tables (2026-12-14) |
| pb `answer` | 0.175 | An answer key of one-letter answers; ParseBench's references hold no one-character words |
| dev `PPT_CalculusReview_page_009` | 0.400 | Axis ticks of a plot printed as text; 9 reference words |
| dev `scihub_jp.2017.29.pdf_0` | 0.511 | The reference holds 312 of the page's words; we print 875 |

None of these is a reading error the reader could fix without copying one
benchmark's conventions at the cost of another's.

## 2026-12-15, the site's ParseBench images

The local ParseBench images were JPEG renders (`pdftoppm -r 200 -jpeg
-jpegopt quality=90`). The site's images are not published, so each render
below was read by raw Indra (ppu-indra-ocr 0.3.2, the site's "Indra OCR
1.2") on the site's 40 ParseBench sample pages and compared with the site's
published Indra text.

| Render of page 1 | Published Indra text reproduced |
|---|---|
| `pdftoppm -r 200 -png` | 40 of 40 |
| `pdftoppm -r 200 -jpeg -jpegopt quality=90` (used until now) | 18 |
| `pdftoppm -r 150 -jpeg` | 9 |
| `pdftoppm -r 300 -jpeg` | 6 |
| `mutool draw -r 200` (PNG) | 6 |
| `pdftoppm -r 144 -jpeg`, `pdftocairo -r 200 -jpeg` | 4 |
| The page's embedded image (18 pages have one) | 0 of 12 readable |

snow-ocr 1.0.0 (tag v1.0.0, a worktree with its own lockfile) on the PNG
renders gives the published snow-ocr Markdown on 40 of 40 pages. The site's
ParseBench images are therefore `pdftoppm -r 200 -png` renders (high
confidence). `bench/make-page-sets.ts` now writes PNG renders to
bench/data/img-pb-png, and every ParseBench set file names `.png` images.

On these 40 pages, `main` (fc1f1d1) on the PNG renders scores an F1 sum of
36.476, against 36.498 for 1.0.0: -0.022, or -0.23 page-points at site
counts (-0.022 x 420 / 40). On the JPEG renders the same code scored 36.125,
and `reso` alone fell from 0.619 to 0.208 because the JPEG render reads one
`$` as `S`. Every ParseBench comparison before this date used the JPEG
renders. The full runs below show that the render changes both versions by
about the same amount, so the ParseBench change in the projection stands.

### All 461 ParseBench pages, both renders

`main` (fc1f1d1) and 1.0.0 (worktree at v1.0.0) on every local ParseBench
page, F1 summed over pages; site page-points are x 420 / 461. Saved runs:
`bench/out/nn/png-pb`, `v100-png-pb`, `r15-pb` (JPEG), `v100-jpg-pb`.

| | PNG renders (the site's) | JPEG renders (used until now) |
|---|---|---|
| `main` - 1.0.0, all pages | +3.599 (site +3.28), 57 up 32 down | +3.510 (site +3.20), 56 up 35 down |
| The 90 pages of this session's tuning samples | +0.10 | +0.11 |
| The 371 other pages | +3.18 | +3.09 |
| The site's 40 sample pages | -0.02 | -0.02 |
| The 72 pages that RESULTS.md or the reviews name | +3.06 (0.047 a page) | +3.11 |
| The 389 pages never named | +0.22 (0.0006 a page) | +0.09 |

PNG against JPEG, same version: 1.0.0 +0.38, `main` +0.46. The render moves
the absolute ParseBench score by about 0.4 page-points for both versions,
and the change between versions by +0.08. The projection adds the change
between versions to the site's own 1.0.0 score, so it stays within 0.1
page-points.

Most of the gain is on pages that earlier analyses looked at: `sparse ikea`
0 -> 0.947, `ocr protest` 0.188 -> 0.969, `sparse blank` 0 -> 0.737,
`ocr skewmac` 0.333 -> 0.776. The site scores the same pages from the same
images, so these gains count there. On pages nobody looked at, the gain is
0.0006 a page: the rules repair specific failures (empty output, dense print,
sparse blocks) and do little elsewhere. This is the measure to use for
documents outside the benchmark.

On the Mac both first runs stopped at a page with "no page after 300 s".
The pmset log shows the Mac in idle sleep from 08:40; the pool's timer
counts time asleep. The same pages read in 12 to 14 s with the Mac awake
(`caffeinate -i`). Run long benchmarks under `caffeinate -i`.

## 2026-12-16, `install-cuda` on a GB10

First run on the machine: DGX Spark, driver 580.95.05, compute capability
12.1, CUDA 13.0, cuDNN 9.20 (cu13, from a Python wheel on
`LD_LIBRARY_PATH`), snow-ocr 1.0.1.

The release build (`ort-1.31.1-linux-arm64-cuda13`) does not load its CUDA
provider. `ldd -r libonnxruntime_providers_cuda.so` lists 8 undefined
symbols, all `tma_warp_specialized_generic_moe_gemm_kernelLauncher<Sm120,
__nv_fp4_e2m1, ...>`, and the test convolution of `install-cuda` fails with
"OrtSessionOptionsAppendExecutionProvider_Cuda: Failed to load shared
library". In ONNX Runtime 1.31.1, `cmake/external/cuda_configuration.cmake`
keeps the SM120 kernels only when an architecture matches `^120([af])?$`, so
a build for 121 alone defines `EXCLUDE_SM_120` and empties those launchers,
while `COMPILE_BLACKWELL_SM120_TMA_GROUPED_GEMMS`, set for 120 or 121, keeps
the MoE dispatcher calling them. The CI job could not see it: the binding
loads and lists `cuda` without loading the provider library, and the CPU
run never opens it.

`.github/onnxruntime/sm121-keeps-sm120-kernels.patch` keeps the SM120
kernels when 121 is requested. Upstream rewrote this gating in
microsoft/onnxruntime#34089 (in v1.32.0, not in 1.31.1). A build of 1.31.1
with the patch, made on the machine (NGC `pytorch:25.11-py3` container,
`CMAKE_CUDA_ARCHITECTURES=121`, flash and memory-efficient attention left
on), has only `Provider_GetHost` undefined, which ONNX Runtime provides when
it loads the library. The test convolution returns 45, 54, 81, 90 on the
GPU.

With that build, the 86 pages of benchmars' set, one at a time:

| | p50 | p95 | Total |
|---|---|---|---|
| CPU | 1155 ms | 4127 ms | 139.0 s |
| GPU | 884 ms | 3850 ms | 115.6 s |

Only Paddle's layout model and ArbDR run on the GPU, as on x64, so the whole
run is 1.2 times faster. 51 of the 86 pages have the same Markdown as on the
CPU; the other 35 were not scored.

The workflow now applies the patch and, before the CPU check, runs
`ldd -r` on the provider library with the CUDA toolkit's `libcuda.so` stub
in place of the driver, and fails on any undefined symbol other than
`Provider_GetHost`. On the release build's library that check reports the 8
symbols; on the patched build's it passes.

## 2026-12-16, the site's run of 1.2.0

Benchmars published snow-ocr 1.2.0 (CPU) on 2026-12-16 (`data/ocr_v2.en.json`, `updated` 2026-12-16). Only snow-ocr and OCRia were run again; every other engine has the numbers of 2026-12-10.

| | Word F1 | OmniDocBench | ParseBench | DocParsingBench | Pages/min | CPU s a page |
|---|---|---|---|---|---|---|
| Unlimited-OCR-2 | 0.93775 | 0.9538 | 0.9268 | 0.9186 | 7.0 | 10.1 |
| snow-ocr 1.2.0 | 0.93660 | 0.9506 | 0.9117 | 0.9365 | 40.8 | 4.01 |
| snow-ocr 1.0.0 | 0.92379 | 0.9425 | 0.9077 | 0.9049 | 48.9 | 3.07 |

Gap to Unlimited-OCR-2: 0.00115 a page, about 1.8 page-points (0.00115 x 1,557 scored pages). Per dataset, in page-points (difference x pages): OmniDocBench -0.0031 x 747 = -2.3, ParseBench -0.0151 x 420 = -6.3, DocParsingBench +0.0179 x 390 = +7.0.

Gain over 1.0.0 per dataset, site against local:

| | Site | Local |
|---|---|---|
| OmniDocBench | +0.0081 | +0.0084 (510 pages of orig, heldout and dev) |
| DocParsingBench | +0.0316 | +0.0320 |
| ParseBench | +0.0040 (+1.68 page-points) | +3.60 page-points on 461 pages |

The ParseBench difference is the page set, not the reading. Per category the gains agree within 0.1 page-points, except text_sparse: local 12 pages +1.68, site 2 pages 0.00 (`out/render/pb-cat.ts`). The site's 420 pages are not a uniform sample of our 461 (multilang 10 against 22, sparse 2 against 12, dense 10 against 9). The earlier statement "+3.28 site page-points" scaled 461 to 420 uniformly and was wrong.

Reproduction: on the 125 site sample pages from sets we already read, the site's published 1.2.0 text is the same as our local output (r15 runs, png-pb) on 110, apart from whitespace. 15 differ: 14 have the same F1, and dpb__manufacturing_operation_sop_00055 scores 0.800 on the site against 0.781 locally. The F1 sums are 114.519 and 114.500 (`out/render/site-vs-local.ts`). The other 25 sample pages are not in our read sets and were skipped without reading.

Tuning check. The site's "snow-ocr tuning" breakdown splits 245 never-tuned OmniDocBench pages from the rest. snow-ocr minus Unlimited-OCR-2: -0.0038 on the 245 pages; about -0.0029 on the other OmniDocBench pages ((F1 x 747 - F1_untuned x 245) / 502, for both engines: 0.9534 against 0.9563). The tuned pages are 0.0009 a page better, about 0.2 page-points on 245 pages. Most of the gain holds on pages never used for tuning.

Speed: pages per minute fell 17% (48.9 to 40.8), batch pages per minute 21% (189 to 150), median page time rose 37% (806 to 1,107 ms). The README estimate of 8% was wrong.

## 2026-12-16, phone photos: Real5-OmniDocBench

[Real5-OmniDocBench](https://huggingface.co/datasets/PaddlePaddle/Real5-OmniDocBench) (Apache-2.0, ECCV 2026) photographs the 1,355 OmniDocBench v1.5 pages under five conditions; every condition except Scanning was "manually captured with handheld mobile devices". `bench/make-real5-sets.ts` lists the photos of the pages we had already read (originals, held-out and development halves; 436 of 510, the 74 `page-<uuid>` ids are not in Real5: 43 academic papers, 24 books, 7 other), so no photo of the sealed final half was fetched. `bench/fetch-real5.ts` downloaded the Warping, Illumination and Skew photos (1,308 files, 4.43 GB, each checked against its size and sha256) to NakaNino. The photos are 2160 x 3840 to 4032 x 3024 and show the desk or wall around the page.

snow-ocr 1.2.0 as shipped, document mode, NakaNino CPU, 5 workers x 2 threads; references and scorer as for the digital pages; digital F1 from the r15 runs of the same pages (`out/render/real5-cmp.ts`). 431 of 436 pages are scored (5 have no reference words).

| Condition | Digital | Photo | Difference a page | Page-points | Pages > 0.1 worse | Pages/min | Peak MiB |
|---|---|---|---|---|---|---|---|
| Warping, orig + heldout (231) | 0.9584 | 0.9212 | -0.0371 | -8.58 | 28 | | |
| Warping, dev (200) | 0.9435 | 0.9083 | -0.0352 | -7.05 | 22 | 31.7 | 11,764 |
| Illumination, orig + heldout | 0.9584 | 0.8956 | -0.0628 | -14.50 | 49 | | |
| Illumination, dev | 0.9435 | 0.8846 | -0.0589 | -11.78 | 34 | 33.4 | 12,378 |
| Skew, orig + heldout | 0.9584 | 0.8844 | -0.0740 | -17.10 | 32 | | |
| Skew, dev | 0.9435 | 0.8579 | -0.0856 | -17.12 | 40 | 25.8 | 12,481 |

Pages read almost blank (photo F1 < 0.2, digital > 0.8; `out/render/real5-lost.ts`): Warping 1 page (1.00 of 15.63 page-points lost), Illumination 2 (1.73 of 26.27), Skew 14 (12.83 of 34.22, 38%). Two of the Skew pages, looked at: a Putnam solutions page and a reference list, each turned about 15 to 20 degrees and seen at an angle, with the page on about two thirds of the frame; snow-ocr printed 32 and 3 bytes. Slowest page 77 s (Skew), under the 300 s limit.

No rule was changed for this run. Rules for photos are to be designed on the orig + heldout half and adopted only if they also hold on the dev half.

## 2026-12-17, skewed photos read almost blank, and flattening by coverage

Diagnosis on the six Skew design pages read almost blank (photo F1 under 0.2): five are portrait pages turned 15 to 20 degrees and seen at an angle. Indra's detector found no usable lines, so it measured no tilt (no `untilt`), and ArbDR measured them flat (bend 0.89 to 1.61 degrees, under the 2 degree limit), so nothing straightened them. ArbDR forced on them (`bench/force-flatten.ts`, flatLimitDegrees 0) crops the page, removes the turn and the angle, and the five read 0.86 to 1.00. The sixth is landscape and stays at 0. One development-half Skew photo (a reference list) and one development output (`jiaocai..._854`) were opened before this rule was frozen; no other development photo, output or block was opened.

Every design page forced through ArbDR, then read as usual (NakaNino, 3 workers; as-read F1 from the 1.2.0 runs `real5-*` and `r15-*`; `out/render/ceiling-cmp.ts`):

| Design pages | As read | Forced flat | Page-points | > 0.05 better / worse |
|---|---|---|---|---|
| Skew photos (231) | 0.8844 | 0.9442 | +13.82 | 39 / 2 |
| Warping photos (231) | 0.9212 | 0.9348 | +3.15 | 20 / 0 |
| Illumination photos (231) | 0.8956 | 0.9326 | +8.56 | 56 / 9 |
| Digital originals (85) | 0.9622 | 0.9422 | -1.70 | 1 / 9 |
| Digital held-out (175) | 0.9564 | 0.9364 | -3.50 | 1 / 16 |

`coverage` is the share of the photo inside the page that ArbDR found (its flattened corners mapped back). Medians: digital 1.00 to 1.01, photos 0.60 to 0.75; a quarter of digital pages under 0.96, mostly slides. Flattening every page under coverage 0.9 recovers 21.4 photo page-points but loses 4.3 on 45 digital pages, 4.17 of it on 31 slides (landscape). Portrait pages only, coverage under 0.9. The value is the earlier gate's `FLATTEN_MAX_COVERAGE` (c069179, 2026-12-08: the share of the image the page covers, there combined with bend > 2); here the share is computed from the flattened corners. The design half was also computed at 0.8 and 0.95 (Skew +10.58 / +12.10, Warping +0.91 / +1.08, Illumination +2.74 / +6.49, digital +0.03 / -0.15), so the photo gain moves with the threshold, Illumination most; 0.9 is kept and the development half is the test:

| Design pages | Flattened | Page-points | Forced on all |
|---|---|---|---|
| Skew | 175 / 231 | +11.73 | +13.82 |
| Warping | 188 / 231 | +1.07 | +3.15 |
| Illumination | 146 / 231 | +4.65 | +8.56 |
| Digital originals | 1 / 85 | -0.03 | -1.70 |
| Digital held-out | 12 / 175 | -0.05 | -3.50 |

Landscape pages are left to the existing landscape rule: forced, they gain 3.9 on photos and lose 4.2 on digital pages. Next: the rule in `src/read/page-curl.ts`, then the development-half photos and every digital set (development, DocParsingBench, ParseBench) as the check.

### The rule on the development half and every digital set (r16, not adopted)

`src/read/page-curl.ts`: ArbDR runs with flatLimitDegrees 0; a portrait page is flattened when the bend is above 2 or the page covers less than 0.9 of the image (`takesFlattening`). NakaNino, 3 workers, against 1.2.0 (`out/render/r16-cmp.ts`). Pages the rule did not flatten read as before (16 of 1,348 changed, +0.08 in all: machine differences).

| Set | Pages | Flattened | Page-points | > 0.05 better / worse | ms a flattened page |
|---|---|---|---|---|---|
| Skew photos, development | 200 | 149 | +14.34 | 35 / 0 | 2,602 |
| Warping photos, development | 200 | 168 | +0.83 | 8 / 0 | 2,360 |
| Illumination photos, development | 200 | 126 | +4.30 | 19 / 2 | 2,555 |
| OmniDocBench originals | 85 | 1 | -0.03 | 0 / 0 | |
| OmniDocBench held-out | 175 | 13 | -0.05 | 0 / 1 | |
| OmniDocBench development | 244 | 12 | -0.36 | 0 / 2 | |
| DocParsingBench | 379 | 55 | -1.51 | 2 / 6 | 1,793 |
| ParseBench (PNG renders) | 461 | 70 | -1.21 | 2 / 8 | 1,961 |

The photo gain holds on pages not used to design the rule (+19.47 on 600 development photos against +17.45 on 693 design photos), and the Skew pages read almost blank mostly recover. The digital cost does not hold: PDF renders with white margins cover less than 0.9 (the sample page measures 0.87). Flattened digital pages by kind: DocParsingBench financial reports 25 (-0.37), ParseBench simple text 25 (-0.01) and scans 23 (-0.21). At the site's page counts the rule costs about -3.3 page-points (OmniDocBench -0.44 x 747/504 = -0.65, DocParsingBench -1.51 x 390/379 = -1.55, ParseBench about -1.1), more than the 1.8 gap to Unlimited-OCR-2. Not adopted. A gate must tell a photo's background from a white page margin; the development photos have now been seen once, so the next rule is tested on them again and that is to be reported.

### Background around the page (design half)

`bench/measure-frame.ts` measures, on ArbDR's page outline, the paper's brightness (90th percentile luma inside) and what lies outside it (median luma, spread, saturation). Design pages only: the design photos, the OmniDocBench originals and held-out pages, and halves A of DocParsingBench and ParseBench (split by sha1 of `split-20261217:` + id; halves B are the test). Portrait pages under 0.9 coverage, paper minus outside luma, 5th / 50th / 95th percentile:

| Pages | n | 5% | median | 95% |
|---|---|---|---|---|
| Skew photos | 176 | 29.6 | 65.7 | 83.8 |
| Warping photos | 189 | 35.0 | 60.7 | 170.6 |
| Illumination photos | 147 | 23.6 | 93.9 | 208.6 |
| Digital (OmniDocBench, DPB A, PB A) | 73 | 0 | 0 | 65.9 |

A PDF render's margin is its own paper (0 on 62 of 73 digital pages). The 11 digital pages above 10 have coloured or dark borders (ParseBench `skew3`, a skewed scan, measures 255). At a limit of 5, 10 or 20 the rule keeps 510, 509 or 503 of 512 photos and takes 11, 11 or 8 of 73 digital pages; 10 is used (`PHOTO_MIN_CONTRAST`). On the design half (forced-flat outputs): photos +17.20 page-points (Skew +11.73, Warping +1.07, Illumination +4.40), digital pages flattened 2 of 260 (0.00).

OpenOCRv2 (arXiv 2612.19433, Apache-2.0 weights, PyTorch, CPU) on the six blank Skew design pages as photographed: mean F1 0.554 (0.32 to 0.85), against 0.048 for 1.2.0 and 0.939 for 1.2.0 on the ArbDR-flattened photo; 4 to 42 s a page. It finds the tilted lines Indra misses, but reads them worse than flattening does.

### The background rule on the development half and every digital set (r17)

`takesFlattening`: bend above 2, or coverage under 0.9 with the paper more than 10 brighter than what lies outside the page. NakaNino, 3 workers, against 1.2.0 (`out/render/r16-cmp.ts out/nn/r17 r17`):

| Set | Pages | Flattened | Page-points | Coverage-only rule (r16) |
|---|---|---|---|---|
| Skew photos, development | 200 | 149 | +14.34 | +14.34 |
| Warping photos, development | 200 | 168 | +0.83 | +0.83 |
| Illumination photos, development | 200 | 126 | +4.30 | +4.30 |
| OmniDocBench originals, held-out, development | 504 | 6 | -0.32 | -0.44 |
| DocParsingBench A / B | 195 / 184 | 3 / 2 | -0.02 / -0.03 | -1.14 / -0.36 |
| ParseBench A / B | 227 / 234 | 9 / 2 | -0.21 / -0.12 | -0.51 / -0.70 |

The development photos have been read with both rules (r16, r17); the photo outcome is the same page for page. Four digital pages carry most of the remaining loss (two OmniDocBench development pages, ParseBench `anthropicFirstPage` and the scan `glitch`, together about -0.6). At the site's page counts about -0.8 page-points (OmniDocBench -0.32 x 747/504 = -0.47, DocParsingBench -0.05, ParseBench about -0.30).

Speed, NakaNino, 3 workers, the 175 held-out pages back to back: 1.2.0 33.58 pages/min (median 3,584 ms), the rule 30.60 (4,032 ms), 8.9% fewer pages a minute with 2 pages flattened. flatLimitDegrees 0 makes ArbDR redraw every portrait page to give the mapping; ppu-paddle-ocr has no measure-only call.

## 2026-12-17, OCRia-nano 1.5 for ParseBench scans (not adopted)

On the site (2026-12-16), OCRia 1.5 reads ParseBench scans at 0.9047 against snow-ocr 1.2.0's 0.8829 (+2.23 page-points on 102 pages) and all ParseBench at +2.11. Locally (`run-engine.ts ocria`, PNG renders), OCRia alone against 1.2.0 on the 112 scans: half A (design, 53) +0.81, half B (59) +0.59; the best of the two per page +1.18 / +1.60. On half A the gain is on pages snow-ocr fuses (16 pages +0.65, 6 flattened +0.18); on pages Indra reads alone OCRia is -0.11.

OCRia and Indra on every design page (OmniDocBench originals and held-out, DocParsingBench A, ParseBench A; NakaNino caches in `bench/cache-nn`, `out/render/ocria-design.ts`), OCRia's page in place of snow-ocr's, by snow-ocr's route:

| Set | Fused pages | OCRia - snow-ocr | Indra-alone pages | OCRia - snow-ocr |
|---|---|---|---|---|
| OmniDocBench originals | 65 | -8.18 | 20 | -0.04 |
| OmniDocBench held-out | 131 | -21.19 | 44 | +0.02 |
| DocParsingBench A | 167 | -12.77 | 28 | -0.28 |
| ParseBench A | 71 | +1.64 | 156 | -0.35 |

No band of Indra's unsure share (0 to 1 in nine bands) or of OCRia's mean line confidence (eight bands) has a net gain on fused pages; OCRia's surest pages (mean confidence 0.99 or more, 37) lose 2.28 with no page better by 0.02. A page-level choice by these signals cannot pick OCRia's pages, and an image test does not find the scans: ParseBench "scans" are mostly PDF pages with a scanned image inside (median 79% pure-white pixels, DocParsingBench 85%; `bench/measure-paper.ts`). Not adopted; OCRia's lead on scans stays unexplained at the line level.

### Border check before ArbDR without its limit (r18)

ArbDR keeps 1.2.0's 2-degree limit (bent pages flatten as before). A flat portrait page goes to a second ArbDR service without the limit only when `borderContrast` (paper luma minus the median of the image's outer 5% strip, no model) is above 10; then `isFramedPhoto` (coverage under 0.9, background more than 10 darker than the paper) decides. On the design half the border check passes every photo the full rule flattens (509 of 509) and 29 of 686 digital pages (`bench/measure-border.ts`).

| Set | Flattened | Page-points | r17 |
|---|---|---|---|
| Development photos (600) | 443 | +19.47 | +19.47 |
| OmniDocBench originals, held-out, development | 5 | -0.17 | -0.32 |
| DocParsingBench A / B | 3 / 1 | -0.02 / -0.03 | -0.02 / -0.03 |
| ParseBench A / B | 8 / 1 | -0.21 / -0.01 | -0.21 / -0.12 |

Pages the rule does not flatten read as 1.2.0 (20 of 1,948 changed, +0.08 in all: machine differences). Speed on the 175 held-out pages (NakaNino, 3 workers): 33.74 pages/min against 1.2.0's 33.58. At the site's page counts the digital cost is about -0.5 page-points (OmniDocBench -0.17 x 747/504 = -0.25, DocParsingBench -0.05, ParseBench about -0.20). The development photos have now been read three times (r16, r17, r18) with the same photo outcome.

## 2026-12-17, Surya 2.5 on ParseBench scans (GPU, design half)

Surya 2.5 (Datalab, about 690M parameters, Qwen3.5 architecture, weights under a modified OpenRAIL-M licence): the `surya-ocr` 0.24.1 client with llama.cpp b9037 `llama-server` (Windows CUDA 13.1 build, GGUF `surya-2.5.gguf` + `surya-2.5-mmproj.gguf`, all 25 layers on NakaNino's RTX 3050 Laptop, 4 GB). On Windows the client cannot start the server itself (it calls `os.WNOHANG`), so the run script starts it with Surya's own arguments plus `--alias datalab-to/surya-ocr-2.5` and attaches with `SURYA_INFERENCE_URL`. On the CPU (WSL, llama.cpp CPU build) one page took about 3 minutes and slow pages were sent again; on the GPU 53 pages took 1,335 s (about 25 s a page; 2.9 s to read the image, 18.7 ms a token written).

The 53 design-half scans (`pb-ocr`, half A), full-page mode, block HTML joined in Surya's reading order:

| Reader | F1 |
|---|---|
| snow-ocr 1.2.0 | 0.8853 |
| OCRia 1.5 | 0.9005 |
| Surya 2.5 | 0.9036 |

Surya - snow-ocr +0.97 page-points; better by more than 0.02 on 24 pages, worse on 8 (worst `mariage` 0.70 -> 0.30, `bold` 0.96 -> 0.70; best `routier` 0.60 -> 0.87); the better of the two per page +1.96. Not yet measured: Surya on other page types, a rule that picks its pages or blocks, and half B.

## PP-DocLayoutV4 again, with the current pipeline (not adopted)

ppu-paddle-ocr 6.12.0's `LAYOUT_V4_MODEL_URL` (PP-DocLayoutV4, about 137 MB, quadrilateral boxes and reading order) in place of snow-ocr's int8-backbone V3, everything else as `main` (branch `layout-v4`, switch `SNOW_LAYOUT=v4`). Mac, design pages, against r18 (same code with V3, NakaNino; `out/render/v4-cmp.ts`):

| Set | V3 | V4 | Page-points | Better / worse (> 0.02) |
|---|---|---|---|---|
| OmniDocBench originals (85) | 0.9619 | 0.9609 | -0.08 | 0 / 1 |
| OmniDocBench held-out (175) | 0.9566 | 0.9507 | -1.02 (Textbook -0.72) | 0 / 7 |
| DocParsingBench A (195) | 0.9293 | 0.9350 | +1.11 | 16 / 10 |
| ParseBench A (227) | 0.9016 | 0.9014 | -0.06 | 5 / 4 |

At the site's page counts about -1.0 (OmniDocBench -1.10 x 747/260 = -3.2, DocParsingBench +1.11 x 390/195 = +2.2, ParseBench -0.1). V4 gains on DocParsingBench and loses on OmniDocBench; choosing by dataset would fit the benchmark. Mac, 5 workers: 23 to 30 pages/min, peak 2.7 to 3.1 GB. The photo sets were not run (their images are on NakaNino).

## Pleias-OCR v2.0.0 alone (not adopted)

Pleias-OCR v2.0.0 (PleIAs, 2026-12-08, MIT; 28M parameters, 8.3M active on Latin print; ONNX on the CPU, their `pleias_ocr` Python package, 4 threads, furniture left out as by default). Mac, design pages, against Indra alone (NakaNino caches) and snow-ocr `main` (r18):

| Set | Pleias alone | Indra alone | snow-ocr | Median page |
|---|---|---|---|---|
| OmniDocBench originals (85) | 0.9241 | 0.8912 | 0.9619 | 964 ms |
| OmniDocBench held-out (175) | 0.9077 | 0.8634 | 0.9566 | 943 ms |
| DocParsingBench A (195) | 0.8742 | 0.8756 | 0.9293 | 683 ms |
| ParseBench A (227) | 0.8885 | 0.8992 | 0.9016 | |

Pleias beats Indra on exam papers (0.957 / 0.959 against 0.792 / 0.674), books and academic papers, and loses on magazines, financial reports, SOPs and ParseBench simple text; scans 0.875 (Indra 0.871, snow-ocr 0.884), handwriting 4 pages 0.433 (snow-ocr 0.419). snow-ocr's fused reading is ahead of both on every set. Using it inside snow-ocr would mean porting its detector, router, recognizers and decoding from Python; no measured gain would pay for that now. Kept in mind as an MIT-licensed reader in Indra's size class.

### Pleias-OCR in the pipeline: its line detector in place of Indra's (not adopted)

Upper bound first (saved outputs, design pages): adding to snow-ocr's reading only the reference words it misses and Pleias prints would gain OmniDocBench +1.33, DocParsingBench A +1.00, ParseBench A +2.57 page-points (about +10.6 at the site's counts); adding every extra word Pleias prints loses -8.80, -7.87 and -0.22. Pleias prints no line confidence, so a line-level choice has no signal of its own.

Detector seam (branch `pleias-det`, `SNOW_DETECTOR=pleias`): `detectLines` takes Pleias's boxes (its `detect_page` with non-text boxes removed by its router, from a local Python service) instead of Indra's, and Paddle's recognizer reads them; Indra keeps math, word breaks and every confidence gate. Pleias boxes are moved onto Indra's geometry by the median edge offsets of 8,151 lines matched at IoU 0.5 on the 85 originals, in Indra line heights: top -0.207, bottom +0.090, left -0.142, right +0.326 (1.295 times taller); 11,025 Pleias boxes against 10,610 Indra boxes. Mac, same branch with and without the switch:

| Set | Indra detector | Pleias detector | Page-points | Better / worse (> 0.02) |
|---|---|---|---|---|
| OmniDocBench originals (85) | 0.9619 | 0.9608 | -0.09 | 4 / 5 |
| OmniDocBench held-out (175) | 0.9566 | 0.9539 | -0.47 | 2 / 9 |
| DocParsingBench A (195) | 0.9292 | 0.9220 | -1.41 (SOPs -0.98) | 7 / 21 |
| ParseBench A (227) | 0.9015 | 0.8993 | -0.50 (scans -0.43) | 5 / 7 |

About -5.4 at the site's page counts (OmniDocBench -0.56 x 747/260 = -1.6, DocParsingBench -1.41 x 390/195 = -2.8, ParseBench -0.50 x 420/227 = -0.9). Pages per minute fell from 26 to 44 to 20 to 34, part of it the PNG round trip to the service. Indra's detector stays; Pleias is not ported.
