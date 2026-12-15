/**
 * Background PDF cover queue: renders page 1 of every PDF that has no cover yet,
 * without opening the reader, and hands the image to Rust (`set_cover`), which
 * writes the WebP thumbnails, extracts the palette and emits `book:updated`.
 *
 * At most 2 PDFs render at once; pdf.js runs in its worker and only fetches the
 * byte ranges page 1 needs, so big textbooks on slow drives stay cheap.
 */
import { api } from "./api";
import { isTauri, fileSrc } from "./platform";
import type { Book } from "./types";
import { useEnrich } from "../store/enrich";

const CONCURRENCY = 2;
const WIDTH = 480;
const tried = new Set<number>();
const queue: number[] = [];
let running = 0;
let done = 0;
let total = 0;

type PdfJs = typeof import("pdfjs-dist");
let pdfjsP: Promise<PdfJs> | null = null;
function pdfjs(): Promise<PdfJs> {
  pdfjsP ??= Promise.all([import("pdfjs-dist"), import("pdfjs-dist/build/pdf.worker.min.mjs?url")]).then(([m, w]) => {
    m.GlobalWorkerOptions.workerSrc = w.default;
    return m;
  });
  return pdfjsP;
}

function report() {
  useEnrich.getState().setCovers(running || queue.length ? { done, total } : { done: 0, total: 0 });
  if (!running && !queue.length) {
    done = 0;
    total = 0;
  }
}

/** Queue every PDF book in `books` that still has no cover. */
export function queueMissingPdfCovers(books: Book[]) {
  if (!isTauri) return;
  for (const b of books) {
    if (b.cover320 || !b.formats.includes("pdf") || tried.has(b.id)) continue;
    tried.add(b.id);
    queue.push(b.id);
    total++;
  }
  pump();
}

function pump() {
  report();
  while (running < CONCURRENCY && queue.length) {
    const id = queue.shift()!;
    running++;
    renderCover(id)
      .catch((e) => console.warn(`[covers] book ${id}: ${e}`))
      .finally(() => {
        running--;
        done++;
        pump();
      });
  }
}

async function renderCover(bookId: number) {
  const detail = await api.getBook(bookId);
  if (detail.cover320) return; // Rust found an embedded/online cover meanwhile
  const file = detail.files.find((f) => f.format === "pdf");
  if (!file) return;
  const lib = await pdfjs();
  const task = lib.getDocument({ url: fileSrc(file.path)!, disableAutoFetch: true, disableStream: false });
  let canvas: HTMLCanvasElement | null = null;
  try {
    const doc = await task.promise;
    const page = await doc.getPage(1);
    const vp1 = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: WIDTH / vp1.width });
    canvas = document.createElement("canvas");
    canvas.width = Math.round(vp.width);
    canvas.height = Math.round(vp.height);
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    const dataUrl = canvas.toDataURL("image/jpeg", 0.88);
    // Rust re-encodes to WebP tiers, extracts the palette and emits book:updated
    await api.setCover(bookId, { dataBase64: dataUrl, onlyIfMissing: true, source: "pdfpage" });
  } finally {
    if (canvas) canvas.width = canvas.height = 0;
    await task.destroy();
  }
}
