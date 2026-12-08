// The playground page: picks a file, sends it to the worker (worker.ts), and
// shows each page beside its Markdown. Pointing at a block of the preview
// lights its region on the page, and pointing at a region lights its block.
import { alignBlocks } from "./align.ts";
import { renderMarkdown } from "./markdown.ts";
import type { FileKind, FromWorker, PageView, ReadMode, ToWorker } from "./messages.ts";

/**
 * MB each mode downloads on a first visit, set by playground/build.ts.
 * Document mode's figure leaves out the quick mode models it shares.
 */
const DOWNLOAD_MB: Record<ReadMode, number> = { document: DOC_MB, quick: QUICK_MB };
declare const DOC_MB: number;
declare const QUICK_MB: number;

/**
 * A mode's models. The page starts quick mode on load and document mode when
 * quick mode is ready. Legal moves: downloading -> paused | ready | cancelled |
 * failed (worker or visitor), paused -> downloading | cancelled (visitor),
 * cancelled | failed | held -> downloading (visitor, or a document-mode read).
 * held is document mode's start in a browser in data-saver mode.
 * ready is the only terminal state.
 */
type ModelState = "waiting" | "held" | "downloading" | "paused" | "ready" | "cancelled" | "failed";
const NAME: Record<ReadMode, string> = { quick: "quick mode", document: "document mode" };
const SAMPLE_URL = "./sample-page.png";
const SVG_NS = "http://www.w3.org/2000/svg";
const IMAGE_NAME = /\.(png|jpe?g|webp)$/i;
const EXTENSION = /\.[^.]+$/;

const $ = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;
const ui = {
  modes: $<HTMLFieldSetElement>("modes"),
  choose: $<HTMLLabelElement>("choose"),
  file: $<HTMLInputElement>("file"),
  status: $<HTMLDivElement>("status"),
  statusText: $<HTMLSpanElement>("status-text"),
  progress: $<HTMLProgressElement>("progress"),
  retry: $<HTMLButtonElement>("retry"),
  pageHead: $<HTMLDivElement>("page-head"),
  prev: $<HTMLButtonElement>("prev"),
  next: $<HTMLButtonElement>("next"),
  pageCount: $<HTMLSpanElement>("page-count"),
  pageView: $<HTMLDivElement>("page-view"),
  svg: $<SVGSVGElement>("page-svg"),
  pageNote: $<HTMLParagraphElement>("page-note"),
  tabPreview: $<HTMLButtonElement>("tab-preview"),
  tabRaw: $<HTMLButtonElement>("tab-raw"),
  preview: $<HTMLElement>("preview"),
  raw: $<HTMLPreElement>("raw"),
  copy: $<HTMLButtonElement>("copy"),
  download: $<HTMLButtonElement>("download"),
  firstNote: $<HTMLParagraphElement>("first-note"),
  models: $<HTMLDivElement>("models"),
  modelsText: $<HTMLSpanElement>("models-text"),
  modelsProgress: $<HTMLProgressElement>("models-progress"),
  modelsPause: $<HTMLButtonElement>("models-pause"),
  modelsCancel: $<HTMLButtonElement>("models-cancel"),
  modelsStart: $<HTMLButtonElement>("models-start"),
  drop: $<HTMLDivElement>("drop"),
};

type Source = { name: string; kind: FileKind; bytes: ArrayBuffer; imageUrl: string | null };
type Shown = { width: number; height: number; url: string; view: PageView | null };

let source: Source | null = null;
let readId = 0;
let busy = false;
let pages: PageView[] = [];
let pageUrls: string[] = [];
let current = 0;
const models: Record<ReadMode, { state: ModelState; bytes: Map<string, number>; fromCache: boolean; error: string }> = {
  quick: { state: "downloading", bytes: new Map(), fromCache: false, error: "" },
  document: { state: "waiting", bytes: new Map(), fromCache: false, error: "" },
};
const blockElements = new Map<string, HTMLElement>();

const worker = new Worker(new URL("./worker.js", import.meta.url), { type: "module" });
const mode = (): ReadMode => (ui.modes.querySelector("input:checked") as HTMLInputElement).value as ReadMode;
const markdown = () => pages.map((p) => p.markdown).join("\n\n---\n\n");

ui.firstNote.textContent = "Choose a file or drop one on this page, and its Markdown appears here.";
const post = (m: ToWorker, transfer: Transferable[] = []) => worker.postMessage(m, transfer);

const mb = (mode: ReadMode) => [...models[mode].bytes.values()].reduce((a, b) => a + b, 0) / 1e6;

/** Shows the mode whose models the visitor waits for: quick mode first, then document mode. */
function drawModels(): void {
  const mode: ReadMode = models.quick.state === "ready" ? "document" : "quick";
  const m = models[mode];
  const got = Math.round(mb(mode));
  const of = `${got} of about ${Math.max(got, DOWNLOAD_MB[mode])} MB`;
  const show = (text: string, buttons: { pause?: string; cancel?: boolean; start?: string; progress?: boolean } = {}) => {
    ui.models.hidden = false;
    ui.models.classList.toggle("failed", m.state === "failed");
    ui.modelsText.textContent = text;
    ui.modelsProgress.hidden = !buttons.progress;
    ui.modelsProgress.value = Math.min(1, mb(mode) / DOWNLOAD_MB[mode]);
    ui.modelsPause.hidden = !buttons.pause;
    ui.modelsPause.textContent = buttons.pause ?? "";
    ui.modelsCancel.hidden = !buttons.cancel;
    ui.modelsStart.hidden = !buttons.start;
    ui.modelsStart.textContent = buttons.start ?? "";
  };
  const inBackground = mode === "document" ? " in the background" : "";
  switch (m.state) {
    case "waiting":
    case "downloading":
      if (m.fromCache && got === 0) return show(`Loading the ${NAME[mode]} models from this browser`);
      return show(`Downloading the ${NAME[mode]} models${inBackground}: ${of}`, { progress: true, ...(mode === "document" ? { pause: "Pause", cancel: true } : {}) });
    case "paused":
      return show(`The ${NAME[mode]} download is paused at ${of}`, { progress: true, pause: "Resume", cancel: true });
    case "held":
      return show(`Document mode needs about ${DOWNLOAD_MB.document} MB of models, and they download when you choose Download.`, { start: "Download" });
    case "cancelled":
      return show(`The ${NAME[mode]} download is cancelled, and a ${NAME[mode]} read starts it again.`, { start: "Download" });
    case "failed":
      return show(`The ${NAME[mode]} models did not download: ${m.error}`, { start: "Try again" });
    case "ready":
      ui.models.hidden = true;
  }
}

function prepare(mode: ReadMode): void {
  models[mode].state = "downloading";
  post({ type: "prepare", mode });
  drawModels();
}

ui.modelsPause.addEventListener("click", () => {
  const paused = models.document.state === "paused";
  models.document.state = paused ? "downloading" : "paused";
  post({ type: "downloads", action: paused ? "resume" : "pause" });
  drawModels();
});
ui.modelsCancel.addEventListener("click", () => post({ type: "downloads", action: "cancel" }));
ui.modelsStart.addEventListener("click", () => prepare(models.quick.state === "ready" ? "document" : "quick"));

function setStatus(text: string, opts: { progress?: number; failed?: boolean } = {}): void {
  ui.status.hidden = false;
  ui.status.classList.toggle("failed", !!opts.failed);
  ui.statusText.textContent = text;
  ui.progress.hidden = opts.progress === undefined;
  if (opts.progress !== undefined) ui.progress.value = Math.min(1, opts.progress);
  ui.retry.hidden = !opts.failed;
}

function setBusy(on: boolean): void {
  busy = on;
  for (const input of ui.modes.querySelectorAll("input")) input.disabled = on;
  ui.file.disabled = on;
  ui.choose.setAttribute("aria-disabled", String(on));
}

/** Draws the page and, when they fit it, snow-ocr's block regions. */
function drawPage(shown: Shown): void {
  ui.svg.replaceChildren();
  ui.svg.setAttribute("viewBox", `0 0 ${shown.width} ${shown.height}`);
  // Sized by the page, so it sits on the pane with no bars around it.
  ui.svg.setAttribute("width", String(shown.width));
  ui.svg.setAttribute("height", String(shown.height));
  const image = document.createElementNS(SVG_NS, "image");
  image.setAttribute("href", shown.url);
  image.setAttribute("width", String(shown.width));
  image.setAttribute("height", String(shown.height));
  ui.svg.append(image);
  const view = shown.view;
  ui.pageNote.hidden = !view || view.boxesFitImage;
  if (!view?.boxesFitImage) return;
  view.blocks.forEach((b, i) => {
    const r = document.createElementNS(SVG_NS, "rect");
    r.setAttribute("x", String(b.box.x0));
    r.setAttribute("y", String(b.box.y0));
    r.setAttribute("width", String(Math.max(1, b.box.x1 - b.box.x0)));
    r.setAttribute("height", String(Math.max(1, b.box.y1 - b.box.y0)));
    r.setAttribute("rx", String(Math.max(4, shown.width / 300)));
    r.dataset.key = `${view.index}:${i}`;
    ui.svg.append(r);
  });
}

function showPage(index: number): void {
  const view = pages[index];
  if (!view) return;
  current = index;
  drawPage({ width: view.width, height: view.height, url: pageUrls[index]!, view });
  ui.pageHead.hidden = source?.kind !== "pdf";
  ui.pageCount.textContent = `Page ${index + 1} of ${pagesTotal ?? pages.length}`;
  ui.prev.disabled = index === 0;
  ui.next.disabled = index >= pages.length - 1;
}

/** Shows page `index` and moves the Markdown to it, so the two panes show one page. */
function goToPage(index: number): void {
  showPage(index);
  const panel = ui.raw.hidden ? ui.preview : ui.raw;
  const target = panel.querySelector(`[data-page="${index}"]`);
  const pane = panel.parentElement!;
  // Scrolls only the Markdown pane; scrollIntoView would move the window too.
  if (target) pane.scrollTo({ top: pane.scrollTop + target.getBoundingClientRect().top - pane.getBoundingClientRect().top, behavior: "smooth" });
}

function light(key: string | null): void {
  for (const el of ui.preview.querySelectorAll(".lit")) el.classList.remove("lit");
  for (const el of ui.svg.querySelectorAll(".lit")) el.classList.remove("lit");
  if (!key) return;
  const [page] = key.split(":").map(Number);
  if (page !== current) showPage(page!);
  blockElements.get(key)?.classList.add("lit");
  ui.svg.querySelector(`rect[data-key="${key}"]`)?.classList.add("lit");
}

function appendPreview(view: PageView, total: number | null): void {
  if (total !== 1) {
    const label = document.createElement("p");
    label.className = "page-label";
    label.textContent = `Page ${view.index + 1}`;
    label.dataset.page = String(view.index);
    ui.preview.append(label);
  }
  const fragment = renderMarkdown(view.markdown);
  const elements = [...fragment.children] as HTMLElement[];
  const pairs = view.boxesFitImage ? alignBlocks(elements, view.blocks) : elements.map(() => -1);
  elements.forEach((el, i) => {
    if (pairs[i]! < 0) return;
    const key = `${view.index}:${pairs[i]}`;
    el.classList.add("block");
    el.dataset.key = key;
    el.tabIndex = 0;
    blockElements.set(key, el);
  });
  ui.preview.append(fragment);
  const raw = document.createElement("span");
  raw.dataset.page = String(view.index);
  raw.textContent = (view.index > 0 ? "\n---\n\n" : "") + view.markdown + "\n";
  ui.raw.append(raw);
}

async function pageUrl(view: PageView): Promise<string> {
  if (!view.image) return source!.imageUrl!;
  const canvas = new OffscreenCanvas(view.image.width, view.image.height);
  canvas.getContext("2d")!.drawImage(view.image, 0, 0);
  view.image.close();
  return URL.createObjectURL(await canvas.convertToBlob({ type: "image/png" }));
}

let pagesTotal: number | null = null;
let pending = Promise.resolve();

worker.onmessage = (event: MessageEvent<FromWorker>) => {
  const m = event.data;
  if ("id" in m && m.id !== readId) return;
  // Page images are converted in order, so pages keep their order.
  pending = pending.then(() => handle(m));
};

async function handle(m: FromWorker): Promise<void> {
  switch (m.type) {
    case "download": {
      const own = models[m.mode];
      if (m.fromCache) own.fromCache = true;
      else own.bytes.set(m.url, m.loaded);
      drawModels();
      return;
    }
    case "prepared":
      models[m.mode].state = "ready";
      if (m.mode === "quick") {
        // The first view is the sample page beside its reading.
        if (!source) void readSample();
        // A browser in data-saver mode starts the larger download only when asked.
        if (models.document.state === "waiting" && !saveData()) prepare("document");
        else if (models.document.state === "waiting") models.document.state = "held";
      }
      drawModels();
      return;
    case "prepare-failed":
      models[m.mode].state = m.cancelled ? "cancelled" : "failed";
      models[m.mode].error = m.message;
      drawModels();
      return;
    case "loading":
      setStatus(models[mode()].state === "ready" ? "Opening the models" : `Waiting for the ${NAME[mode()]} models`);
      return;
    case "reading":
      pagesTotal = m.pages;
      setStatus(m.pages > 1 ? `Reading page ${m.page} of ${m.pages}` : "Reading the page");
      return;
    case "page": {
      const view: PageView = m;
      pageUrls[view.index] = await pageUrl(view);
      pages[view.index] = view;
      appendPreview(view, pagesTotal);
      // Redraws the shown page and the pager's count.
      showPage(current);
      ui.copy.disabled = ui.download.disabled = false;
      return;
    }
    case "done":
      setBusy(false);
      setStatus(pages.length > 1 ? `Read ${pages.length} pages in ${m.seconds.toFixed(1)} s` : `Read the page in ${m.seconds.toFixed(1)} s`);
      return;
    case "failed":
      setBusy(false);
      setStatus(`The read stopped: ${m.message}`, { failed: true });
      return;
  }
}

worker.onerror = (e) => {
  setBusy(false);
  setStatus(`The read stopped: ${e.message || "the worker failed"}`, { failed: true });
};

function kindOf(name: string, type: string, bytes: ArrayBuffer): FileKind | null {
  const head = new Uint8Array(bytes, 0, Math.min(4, bytes.byteLength));
  if (type === "application/pdf" || String.fromCharCode(...head) === "%PDF") return "pdf";
  if (type.startsWith("image/") || IMAGE_NAME.test(name)) return "image";
  return null;
}

function read(): void {
  if (!source || busy) return;
  readId++;
  for (const url of pageUrls) if (url !== source.imageUrl) URL.revokeObjectURL(url);
  pages = [];
  pageUrls = [];
  current = 0;
  pagesTotal = null;
  blockElements.clear();
  const wanted = models[mode()];
  if (wanted.state === "cancelled" || wanted.state === "failed" || wanted.state === "held") prepare(mode());
  if (wanted.state === "paused") ui.modelsPause.click();
  ui.preview.replaceChildren();
  ui.raw.replaceChildren();
  ui.copy.disabled = ui.download.disabled = true;
  ui.pageNote.hidden = true;
  setBusy(true);
  setStatus("Starting");
  const bytes = source.bytes.slice(0);
  post({ type: "read", id: readId, mode: mode(), kind: source.kind, bytes }, [bytes]);
}

async function useFile(file: File): Promise<void> {
  if (busy) return;
  const bytes = await file.arrayBuffer();
  const kind = kindOf(file.name, file.type, bytes);
  if (!kind) {
    setStatus(`${file.name} is not a PNG, JPEG, WebP or PDF file, so choose another file.`, { failed: true });
    ui.retry.hidden = true;
    return;
  }
  if (source?.imageUrl) URL.revokeObjectURL(source.imageUrl);
  const imageUrl = kind === "image" ? URL.createObjectURL(file) : null;
  source = { name: file.name, kind, bytes, imageUrl };
  if (imageUrl) {
    const img = new Image();
    img.src = imageUrl;
    await img.decode();
    drawPage({ width: img.naturalWidth, height: img.naturalHeight, url: imageUrl, view: null });
  } else {
    ui.svg.replaceChildren();
  }
  ui.pageHead.hidden = true;
  read();
}

async function showSample(): Promise<void> {
  const img = new Image();
  img.src = SAMPLE_URL;
  await img.decode();
  drawPage({ width: img.naturalWidth, height: img.naturalHeight, url: SAMPLE_URL, view: null });
}

ui.file.addEventListener("change", () => {
  const f = ui.file.files?.[0];
  if (f) void useFile(f);
  ui.file.value = "";
});
async function readSample(): Promise<void> {
  const blob = await (await fetch(SAMPLE_URL)).blob();
  await useFile(new File([blob], "sample-page.png", { type: "image/png" }));
}
const saveData = () => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
ui.retry.addEventListener("click", read);
ui.modes.addEventListener("change", read);
ui.prev.addEventListener("click", () => goToPage(current - 1));
ui.next.addEventListener("click", () => goToPage(current + 1));

ui.preview.addEventListener("pointerover", (e) => light((e.target as Element).closest<HTMLElement>(".block")?.dataset.key ?? null));
ui.preview.addEventListener("pointerleave", () => light(null));
// Touch and keyboard: a tap or focus lights the block and brings its region into view.
const keyOf = (e: Event) => (e.target as Element).closest<HTMLElement>(".block")?.dataset.key ?? null;
for (const type of ["click", "focusin"] as const) {
  ui.preview.addEventListener(type, (e) => {
    const key = keyOf(e);
    if (!key) return;
    light(key);
    ui.svg.querySelector(`rect[data-key="${key}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
}
ui.svg.addEventListener("pointerover", (e) => light((e.target as SVGElement).dataset?.key ?? null));
ui.svg.addEventListener("pointerleave", () => light(null));
ui.svg.addEventListener("click", (e) => {
  const key = (e.target as SVGElement).dataset?.key;
  if (key) blockElements.get(key)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
});

function selectTab(raw: boolean): void {
  ui.tabPreview.setAttribute("aria-selected", String(!raw));
  ui.tabRaw.setAttribute("aria-selected", String(raw));
  ui.tabPreview.tabIndex = raw ? -1 : 0;
  ui.tabRaw.tabIndex = raw ? 0 : -1;
  ui.preview.hidden = raw;
  ui.raw.hidden = !raw;
}
ui.tabPreview.addEventListener("click", () => selectTab(false));
ui.tabRaw.addEventListener("click", () => selectTab(true));
for (const tab of [ui.tabPreview, ui.tabRaw]) {
  tab.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const raw = tab === ui.tabPreview;
    selectTab(raw);
    (raw ? ui.tabRaw : ui.tabPreview).focus();
  });
}

ui.copy.addEventListener("click", async () => {
  await navigator.clipboard.writeText(markdown());
  ui.copy.textContent = "Copied";
  setTimeout(() => (ui.copy.textContent = "Copy"), 1800);
});
ui.download.addEventListener("click", () => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([markdown()], { type: "text/markdown" }));
  a.download = `${(source?.name ?? "page").replace(EXTENSION, "")}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

// A file dropped anywhere on the page is read.
let dragDepth = 0;
window.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types.includes("Files") || busy) return;
  dragDepth++;
  ui.drop.hidden = false;
});
window.addEventListener("dragleave", () => {
  if (--dragDepth <= 0) ui.drop.hidden = true;
});
window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => {
  e.preventDefault();
  dragDepth = 0;
  ui.drop.hidden = true;
  const f = e.dataTransfer?.files[0];
  if (f) void useFile(f);
});

void showSample();
prepare("quick");
