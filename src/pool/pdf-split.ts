// How the pool shares one PDF between its workers: contiguous runs of pages,
// two runs per worker, so a worker that finishes early takes another run while
// a slow page holds up only its own run. Each run carries the whole PDF to its
// worker, so runs are not made smaller than that.

/** Runs of PDF pages, numbers from 1, in order; one run for a one-page PDF or one worker. */
export function pdfPageRuns(pageCount: number, workers: number): number[][] {
  const runs = workers <= 1 ? 1 : Math.min(pageCount, 2 * workers);
  const size = Math.ceil(pageCount / runs);
  const out: number[][] = [];
  for (let first = 1; first <= pageCount; first += size) {
    out.push(Array.from({ length: Math.min(size, pageCount - first + 1) }, (_, i) => first + i));
  }
  return out;
}
