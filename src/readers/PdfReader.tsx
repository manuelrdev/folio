import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";
import { List, Loader2, Moon, Sun, ZoomIn, ZoomOut, MoveHorizontal } from "lucide-react";
import { memo, useCallback, useEffect, useRef, useState } from "react";
import { useReadingSession } from "../hooks/useReadingSession";
import { api } from "../lib/api";
import { fileSrc } from "../lib/platform";
import { useLibrary } from "../store/library";
import type { OpenReader } from "../store/reader";
import { useSettings } from "../store/settings";
import { Panel, ReaderChrome, ToolBtn } from "./ReaderChrome";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface OutlineItem {
  title: string;
  dest: unknown;
  items: OutlineItem[];
}

export function PdfReader({ open, onClose }: { open: OpenReader; onClose: () => void }) {
  const meta = useLibrary((s) => s.byId.get(open.bookId));
  const patchBook = useLibrary((s) => s.patchBook);
  const invert = useSettings((s) => s.pdfInvert);
  const setSetting = useSettings((s) => s.set);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [base, setBase] = useState<{ w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState<number | "fit">("fit");
  const [page, setPage] = useState(1);
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [showOutline, setShowOutline] = useState(false);
  const scroller = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(900);
  const progressRef = useRef(open.progress);

  useReadingSession(open.bookId, open.fileId, () => progressRef.current);

  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    const task = pdfjs.getDocument({ url: fileSrc(open.path)!, disableAutoFetch: true });
    task.promise
      .then(async (d) => {
        if (cancelled) return d.destroy();
        loaded = d;
        const p1 = await d.getPage(1);
        const vp = p1.getViewport({ scale: 1 });
        setBase({ w: vp.width, h: vp.height });
        setDoc(d);
        setOutline(((await d.getOutline()) as OutlineItem[] | null) ?? []);
        if (!meta?.pageCount || meta.pageCount !== d.numPages) api.updateBook(open.bookId, { pageCount: d.numPages }).catch(() => {});
        // first page becomes the cover if the PDF has none yet
        if (!meta?.cover320) {
          const scale = 640 / vp.width;
          const v = p1.getViewport({ scale });
          const c = document.createElement("canvas");
          c.width = v.width;
          c.height = v.height;
          await p1.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: v }).promise;
          api.setCover(open.bookId, { dataBase64: c.toDataURL("image/jpeg", 0.86), onlyIfMissing: true })
            .then(() => useLibrary.getState().refreshBooks())
            .catch(() => {});
        }
        const start = open.location ? parseInt(open.location) : 1;
        requestAnimationFrame(() => jump(start, false));
      })
      .catch((e) => setError(String(e)));
    return () => {
      cancelled = true;
      task.destroy();
      loaded?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.path]);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const scale = base ? (zoom === "fit" ? Math.min(2.5, (Math.min(width, 1100) - 48) / base.w) : zoom) : 1;
  const pageH = base ? base.h * scale : 0;
  const gap = 16;

  const jump = useCallback((n: number, smooth = true) => {
    const el = scroller.current;
    if (!el || !base) return;
    el.scrollTo({ top: (n - 1) * (pageH + gap), behavior: smooth ? "smooth" : "auto" });
  }, [base, pageH]);

  // track current page + persist progress
  useEffect(() => {
    const el = scroller.current;
    if (!el || !doc || !pageH) return;
    let t: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      const n = Math.min(doc.numPages, Math.max(1, Math.floor((el.scrollTop + el.clientHeight * 0.4) / (pageH + gap)) + 1));
      setPage(n);
      const p = doc.numPages <= 1 ? 1 : (n - 1) / (doc.numPages - 1);
      progressRef.current = p;
      if (t) clearTimeout(t);
      t = setTimeout(() => {
        api.saveProgress(open.fileId, p, String(n)).catch(() => {});
        patchBook(open.bookId, { progress: p, lastOpened: Date.now() });
      }, 700);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [doc, pageH, open.fileId, open.bookId, patchBook]);

  // keep the same page in view when zoom changes
  const lastPage = useRef(page);
  lastPage.current = page;
  useEffect(() => {
    jump(lastPage.current, false);
  }, [scale, jump]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) { e.preventDefault(); setZoom(+(scale * 1.15).toFixed(2)); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "-") { e.preventDefault(); setZoom(+(scale / 1.15).toFixed(2)); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "0") { e.preventDefault(); setZoom("fit"); }
      else if (e.key === "ArrowRight" || e.key === "PageDown") jump(page + 1);
      else if (e.key === "ArrowLeft" || e.key === "PageUp") jump(page - 1);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [scale, page, jump, onClose]);

  const goDest = async (dest: unknown) => {
    if (!doc) return;
    const explicit = typeof dest === "string" ? await doc.getDestination(dest) : (dest as unknown[]);
    if (!explicit) return;
    const idx = await doc.getPageIndex(explicit[0] as never);
    jump(idx + 1);
    setShowOutline(false);
  };

  const bg = invert ? "#0e1116" : "#3a3f47";
  const renderOutline = (items: OutlineItem[], depth = 0): React.ReactNode =>
    items.map((o, i) => (
      <div key={i}>
        <button onClick={() => goDest(o.dest)} className="block w-full truncate rounded-lg px-3 py-1.5 text-left text-[13px] hover:bg-white/5" style={{ paddingLeft: 12 + depth * 14 }}>{o.title}</button>
        {o.items?.length ? renderOutline(o.items, depth + 1) : null}
      </div>
    ));

  return (
    <ReaderChrome
      title={meta?.title ?? "PDF"}
      onClose={onClose}
      bg={bg}
      fg="#e6e9ee"
      chrome="rgba(17,23,32,0.88)"
      pinned={showOutline}
      tools={
        <>
          {outline.length > 0 && <ToolBtn label="Outline" onClick={() => setShowOutline(!showOutline)} active={showOutline}><List size={17} /></ToolBtn>}
          <ToolBtn label="Zoom out" onClick={() => setZoom(+(scale / 1.15).toFixed(2))}><ZoomOut size={17} /></ToolBtn>
          <span className="w-12 text-center text-xs tabular-nums opacity-70">{Math.round(scale * 100)}%</span>
          <ToolBtn label="Zoom in" onClick={() => setZoom(+(scale * 1.15).toFixed(2))}><ZoomIn size={17} /></ToolBtn>
          <ToolBtn label="Fit width" onClick={() => setZoom("fit")} active={zoom === "fit"}><MoveHorizontal size={17} /></ToolBtn>
          <ToolBtn label={invert ? "Light pages" : "Dark mode (invert)"} onClick={() => setSetting("pdfInvert", !invert)} active={invert}>{invert ? <Sun size={17} /> : <Moon size={17} />}</ToolBtn>
        </>
      }
      bottomLeft={doc ? `Page ${page} of ${doc.numPages}` : " "}
      bottomRight={doc ? `${Math.round(((page - 1) / Math.max(1, doc.numPages - 1)) * 100)}%` : ""}
    >
      <div ref={scroller} className="absolute inset-0 overflow-auto pt-14">
        {error && <div className="p-10 text-center text-sm opacity-70">Couldn’t open this PDF: {error}</div>}
        {!doc && !error && <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin opacity-60" /></div>}
        {doc && base && (
          <div className="relative mx-auto" style={{ width: base.w * scale, height: doc.numPages * (pageH + gap) }}>
            {Array.from({ length: doc.numPages }, (_, i) => i + 1)
              .filter((n) => Math.abs(n - page) <= 3)
              .map((n) => (
                <PdfPage key={n} doc={doc} n={n} scale={scale} top={(n - 1) * (pageH + gap)} width={base.w * scale} height={pageH} invert={invert} />
              ))}
          </div>
        )}
      </div>
      <Panel open={showOutline} onClose={() => setShowOutline(false)} bg="#111720" fg="#e6e9ee">
        <div className="border-b border-white/10 px-5 py-4 text-sm font-semibold">Outline</div>
        <div className="flex-1 overflow-y-auto p-2">{renderOutline(outline)}</div>
      </Panel>
    </ReaderChrome>
  );
}

const PdfPage = memo(function PdfPage({ doc, n, scale, top, width, height, invert }: {
  doc: PDFDocumentProxy; n: number; scale: number; top: number; width: number; height: number; invert: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    let renderTask: ReturnType<PDFPageProxy["render"]> | null = null;
    let textLayer: pdfjs.TextLayer | null = null;
    (async () => {
      const p = await doc.getPage(n);
      if (cancelled) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = p.getViewport({ scale });
      const canvas = canvasRef.current!;
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      const ctx = canvas.getContext("2d")!;
      renderTask = p.render({ canvas, canvasContext: ctx, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await renderTask.promise.catch(() => {});
      if (cancelled || !textRef.current) return;
      textRef.current.innerHTML = "";
      textRef.current.style.setProperty("--scale-factor", String(scale));
      textRef.current.style.setProperty("--total-scale-factor", String(scale));
      textLayer = new pdfjs.TextLayer({ textContentSource: p.streamTextContent(), container: textRef.current, viewport: vp });
      await textLayer.render().catch(() => {});
    })();
    return () => {
      cancelled = true;
      renderTask?.cancel();
      textLayer?.cancel();
    };
  }, [doc, n, scale]);

  return (
    <div className="absolute left-0 overflow-hidden rounded-sm bg-white shadow-[0_10px_40px_-10px_rgba(0,0,0,0.6)]" style={{ top, width, height }}>
      <canvas ref={canvasRef} className="block" style={invert ? { filter: "invert(0.9) hue-rotate(180deg) brightness(1.05)" } : undefined} />
      <div ref={textRef} className="textLayer absolute inset-0" />
    </div>
  );
});
