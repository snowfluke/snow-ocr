// Model downloads in the playground worker: kept in Cache Storage so a second
// visit reads no model again, counted so the page can show progress, and
// paused or cancelled on request. The engines fetch their own models, so this
// wraps the worker's fetch; only GET requests to the model hosts go through it.
//
// ppu-paddle-ocr fetches its models from a Hugging Face "main" URL, not a
// pinned revision, so the cache name carries the package versions: a build
// with new versions starts a new cache, and old caches are deleted.

const MODEL_HOSTS = new Set(["huggingface.co", "github.com", "raw.githubusercontent.com", "cdn.jsdelivr.net"]);

export type DownloadProgress = { url: string; loaded: number; total: number | null; fromCache: boolean };

/** Thrown into a model fetch that cancel() stopped. */
export class DownloadCancelled extends Error {
  constructor() {
    super("the download was cancelled");
  }
}

/** Pauses, resumes and cancels the model downloads in progress. */
export type DownloadControl = { pause(): void; resume(): void; cancel(): void };

/** Replaces the worker's fetch with one that caches model files in `cacheName`. */
export async function installModelCache(cacheName: string, onProgress: (p: DownloadProgress) => void): Promise<DownloadControl> {
  for (const name of await caches.keys()) if (name.startsWith("snow-ocr-models-") && name !== cacheName) await caches.delete(name);
  const cache = await caches.open(cacheName);
  const network = globalThis.fetch.bind(globalThis);

  let abort = new AbortController();
  let resumed: Promise<void> | null = null;
  let release = () => {};

  const cached = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = new Request(input, init);
    if (request.method !== "GET" || !MODEL_HOSTS.has(new URL(request.url).hostname)) return network(request);
    const kept = await cache.match(request.url);
    if (kept) {
      const size = Number(kept.headers.get("content-length")) || null;
      onProgress({ url: request.url, loaded: size ?? 0, total: size, fromCache: true });
      return kept;
    }
    const signal = abort.signal;
    if (resumed) await resumed;
    const response = await network(request, { signal }).catch((e: unknown) => {
      throw signal.aborted ? new DownloadCancelled() : e;
    });
    if (!response.ok || !response.body) return response;
    const total = Number(response.headers.get("content-length")) || null;
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let loaded = 0;
    // Reading stops while paused, so the network stops too; the whole file is
    // read before it is kept, so a broken or cancelled download is not cached.
    for (;;) {
      if (resumed) await resumed;
      if (signal.aborted) throw new DownloadCancelled();
      const { done, value } = await reader.read().catch((e: unknown) => {
        throw signal.aborted ? new DownloadCancelled() : e;
      });
      if (done) break;
      chunks.push(value);
      loaded += value.byteLength;
      onProgress({ url: request.url, loaded, total, fromCache: false });
    }
    const bytes = await new Blob(chunks as BlobPart[]).arrayBuffer();
    const headers = new Headers(response.headers);
    headers.set("content-length", String(bytes.byteLength));
    await cache.put(request.url, new Response(bytes, { status: 200, headers }));
    return new Response(bytes, { status: 200, headers });
  };
  globalThis.fetch = Object.assign(cached, { preconnect: (network as typeof fetch).preconnect }) as typeof fetch;

  const resume = () => {
    release();
    resumed = null;
  };
  return {
    pause: () => void (resumed ??= new Promise<void>((r) => (release = r))),
    resume,
    cancel: () => {
      abort.abort();
      abort = new AbortController();
      resume();
    },
  };
}
