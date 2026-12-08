# Benchmark

The 86 pages of the Benchmars OCR set (English OmniDocBench pages), scored with word F1 by `bench/benchmars-score.ts`, a copy of the Benchmars scorer. `bench/RESULTS.md` has every measurement and the files that each one used.

## Test files

Benchmars reads the original OmniDocBench page files, 1,100 to 5,000 px wide. Put them in `bench/data/img-orig` and add `IMG=data/img-orig` to each command. Without it, the scripts read the 1,000 px preview files in `bench/data/img`. On the original files, the plain Paddle and Indra engines give their published scores on all 85 scored pages, within 0.002 for each page. On the previews, snow-ocr scored 0.9628. On the original files, the same code scored 0.9575.

## Notes on the results

snow-ocr is 0.35 points above SGLang and 1.68 points above Transformers. On the even half of the pages, snow-ocr is 0.69 points below SGLang. On the odd half, it is 1.36 points above. The rules of the last tuning round come from the same 86 pages. Benchmars scores these same pages, so the tuning applies to the benchmark, but a different set of pages can give a different result.

Benchmars marks a page as failed when the page takes more than 10 times the median time of the engine. On one page at a time with the default 4 threads, the slowest page of snow-ocr took 7.15 times the median. With 2 threads it took 8.4 times, and with 12 threads 5.15 times. No page failed.

The Benchmars machine has 20 CPU cores. The laptop has 6. The pool times are from the laptop, so do not compare them directly with the SGLang time.

## Scripts

| Command | Purpose |
|---|---|
| `bun run check-scorer` | Compares the scorer copy with the published scores |
| `bun bench/run-engine.ts <engine>` | Saves the result of one engine for each page in `bench/cache/` |
| `bun run bench:fusion` | Scores the fusion code on the saved results |
| `bun run bench:sdk [document\|quick]` | Reads all pages through the public interface |
| `bun bench/run-service.ts [document\|quick]` | Reads all pages in one process, one page at a time, as Benchmars measures page time, and checks the 10 times median limit |
| `bun bench/compare-md.ts <folder A> <folder B>` | Compares two runs page by page, with both halves and SGLang's page scores |
| `bun bench/dump-lines.ts` | Saves the blocks, lines and Indra's lines of each page in `bench/out/lines/`, for rules that you test without reading the pages again |
