import * as pdfjs from "pdfjs-dist";
import type { PDFDocumentProxy, PDFPageProxy } from "pdfjs-dist";
import workerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import "pdfjs-dist/web/pdf_viewer.css";
import {
  BookOpen, ChevronLeft, ChevronRight, Highlighter, List, Loader2, Maximize, Moon, MoveHorizontal, RectangleVertical,
  Rows3, StickyNote, Sun, ZoomIn, ZoomOut,
} from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useReadingSession } from "../hooks/useReadingSession";
import { api } from "../lib/api";
import { decodePdfAnchor, encodePdfAnchor, hlColor, mergeLineRects, type PdfAnchor } from "../lib/highlights";
import { fileSrc } from "../lib/platform";
import type { Highlight } from "../lib/types";
import { useLibrary } from "../store/library";
import type { OpenReader } from "../store/reader";
import { useSettings } from "../store/settings";
import { HighlightOutline } from "./HighlightOutline";
import { HighlightPopover, type PopoverTarget } from "./HighlightPopover";
import { Panel, ReaderChrome, ToolBtn } from "./ReaderChrome";

pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;

interface OutlineItem {
  title: string;
  dest: unknown;
  items: OutlineItem[];
}
interface Size { w: number; h: number }

const GAP = 16; // between pages in scroll mode
const SPREAD_GAP = 6; // gutter between the two pages of a spread
const PAD_X = 48;
const PAD_Y = 12;
/** Ctrl/Cmd + wheel zoom range, relative to the auto-fit scale */
const MIN_ZOOM = 0.5;
const MAX_ZOOM = 4;

/** Pages shown together in two-page mode. With a separate cover: [1], [2,3], [4,5]… */
function spreadOf(n: number, total: number, coverAlone: boolean): number[] {
  if (coverAlone) {
    if (n <= 1) return [1];
    const left = n % 2 === 0 ? n : n - 1;
    return left + 1 <= total ? [left, left + 1] : [left];
  }
  const left = n % 2 === 1 ? n : n - 1;
  return left + 1 <= total ? [left, left + 1] : [left];
}

type Pending = { page: number; rects: [number, number, number, number][]; text: string };

export function PdfReader({ open, onClose }: { open: OpenReader; onClose: () => void }) {
  const meta = useLibrary((s) => s.byId.get(open.bookId));
  const patchBook = useLibrary((s) => s.patchBook);
  const invert = useSettings((s) => s.pdfInvert);
  const view = useSettings((s) => s.pdfView);
  const setSetting = useSettings((s) => s.set);
  const setView = useCallback((patch: Partial<typeof view>) => setSetting("pdfView", { ...useSettings.getState().pdfView, ...patch }), [setSetting]);
  const { mode, fit, coverAlone } = view;

  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sizes, setSizes] = useState<Record<number, Size>>({});
  const [page, setPage] = useState(() => Math.max(1, parseInt(open.location ?? "1") || 1));
  const [outline, setOutline] = useState<OutlineItem[]>([]);
  const [panel, setPanel] = useState<null | "outline" | "notes">(null);
  const [vp, setVp] = useState({ w: 900, h: 700 });
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [pending, setPending] = useState<Pending | null>(null);
  const [popover, setPopover] = useState<PopoverTarget | null>(null);
  const [pulse, setPulse] = useState<number | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const progressRef = useRef(open.progress);
  const pageRef = useRef(page);
  pageRef.current = page;

  useReadingSession(open.bookId, open.fileId, () => progressRef.current);

  // ------------------------------------------------------------ load
  useEffect(() => {
    let cancelled = false;
    let loaded: PDFDocumentProxy | null = null;
    const task = pdfjs.getDocument({ url: fileSrc(open.path)!, disableAutoFetch: true });
    task.promise
      .then(async (d) => {
        if (cancelled) return d.destroy();
        loaded = d;
        const p1 = await d.getPage(1);
        const v1 = p1.getViewport({ scale: 1 });
        setSizes({ 1: { w: v1.width, h: v1.height } });
        setDoc(d);
        setOutline(((await d.getOutline()) as OutlineItem[] | null) ?? []);
        if (!meta?.pageCount || meta.pageCount !== d.numPages) api.updateBook(open.bookId, { pageCount: d.numPages }).catch(() => {});
        // render page 1 as the default cover when there is no better one
        if (!meta?.cover320) {
          const v = p1.getViewport({ scale: 640 / v1.width });
          const c = document.createElement("canvas");
          c.width = v.width;
          c.height = v.height;
          await p1.render({ canvas: c, canvasContext: c.getContext("2d")!, viewport: v }).promise;
          api.setCover(open.bookId, { dataBase64: c.toDataURL("image/jpeg", 0.86), onlyIfMissing: true, source: "pdfpage" })
            .then(() => useLibrary.getState().refreshBooks())
            .catch(() => {});
          c.width = c.height = 0;
        }
      })
      .catch((e) => setError(String(e)));
    api.listHighlights(open.bookId).then((hs) => setHighlights(hs.filter((h) => decodePdfAnchor(h.location)))).catch(() => {});
    return () => {
      cancelled = true;
      task.destroy();
      loaded?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.path]);

  const numPages = doc?.numPages ?? 0;
  const base = sizes[1];

  // lazily learn real page sizes (mixed-size PDFs: inserts, fold-outs)
  const ensureSizes = useCallback(async (ns: number[]) => {
    if (!doc) return;
    const missing = ns.filter((n) => n >= 1 && n <= doc.numPages && !sizes[n]);
    if (!missing.length) return;
    const got: Record<number, Size> = {};
    for (const n of missing) {
      const p = await doc.getPage(n);
      const v = p.getViewport({ scale: 1 });
      got[n] = { w: v.width, h: v.height };
    }
    setSizes((s) => ({ ...s, ...got }));
  }, [doc, sizes]);
  const sizeOf = useCallback((n: number): Size => sizes[n] ?? base ?? { w: 612, h: 792 }, [sizes, base]);

  // ------------------------------------------------------------ viewport measurement
  useEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setVp({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const spread = useMemo(() => (mode === "spread" && numPages ? spreadOf(page, numPages, coverAlone) : [page]), [mode, page, numPages, coverAlone]);
  useEffect(() => {
    ensureSizes(mode === "spread" ? spreadOf(page, numPages, coverAlone).concat(page + 2) : [page, page + 1]);
  }, [page, mode, coverAlone, numPages, ensureSizes]);

  // ------------------------------------------------------------ scale
  const fitScaleFor = useCallback((f: "page" | "width") => {
    if (!base) return 1;
    const availW = Math.max(200, vp.w - PAD_X);
    const availH = Math.max(200, vp.h - PAD_Y);
    const fit = f;
    if (mode === "spread") {
      const a = sizeOf(spread[0]);
      // a lone page (cover / last page) keeps the size it would have in a pair
      const b = spread[1] ? sizeOf(spread[1]) : a;
      const byW = (availW - SPREAD_GAP) / (a.w + b.w);
      const byH = availH / Math.max(a.h, b.h);
      return fit === "width" ? byW : Math.min(byW, byH);
    }
    const s = mode === "single" ? sizeOf(page) : base;
    const byW = Math.min(vp.w - PAD_X, 1400) / s.w;
    const byH = availH / s.h;
    return fit === "width" ? byW : Math.min(byW, byH);
  }, [base, vp, mode, spread, page, sizeOf]);
  /** the "auto-fit" scale Ctrl/Cmd+0 returns to */
  const autoScale = fitScaleFor(mode === "scroll" ? "width" : "page");
  const scale = typeof fit === "number" ? fit : fitScaleFor(fit);

  const pageH = base ? base.h * scale : 0;

  // ------------------------------------------------------------ navigation
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reportPage = useCallback((n: number) => {
    if (!numPages) return;
    const p = numPages <= 1 ? 1 : (n - 1) / (numPages - 1);
    progressRef.current = p;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => {
      api.saveProgress(open.fileId, p, String(n)).catch(() => {});
      patchBook(open.bookId, { progress: p, lastOpened: Date.now() });
    }, 700);
  }, [numPages, open.fileId, open.bookId, patchBook]);
  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    api.saveProgress(open.fileId, progressRef.current, String(pageRef.current)).catch(() => {});
  }, [open.fileId]);

  const goTo = useCallback((n: number, opts: { smooth?: boolean; y?: number } = {}) => {
    if (!numPages) return;
    const target = Math.min(numPages, Math.max(1, n));
    setPopover(null);
    if (mode === "scroll") {
      const el = scroller.current;
      if (el && pageH) {
        const top = (target - 1) * (pageH + GAP) + (opts.y != null ? Math.max(0, opts.y * pageH - el.clientHeight * 0.3) : 0);
        el.scrollTo({ top, behavior: opts.smooth === false ? "auto" : "smooth" });
      }
    } else {
      setPage(target);
      reportPage(target);
      const el = scroller.current;
      if (el) {
        const y = opts.y != null ? Math.max(0, opts.y * sizeOf(target).h * scale - el.clientHeight * 0.3) : 0;
        el.scrollTo({ top: y });
      }
    }
  }, [numPages, mode, pageH, reportPage, sizeOf, scale]);

  const step = useCallback((dir: 1 | -1) => {
    if (mode === "spread") {
      const s = spreadOf(pageRef.current, numPages, coverAlone);
      goTo(dir === 1 ? s[s.length - 1] + 1 : s[0] - 1);
    } else goTo(pageRef.current + dir);
  }, [mode, numPages, coverAlone, goTo]);

  // initial position / focus a highlight / keep page when switching mode or zoom
  const didInit = useRef(false);
  /** set by the zoom layout effect so this effect leaves the anchored scroll alone */
  const zoomAnchoredRecently = useRef(false);
  useEffect(() => {
    if (!doc || !base) return;
    const focus = !didInit.current ? open.focusHighlight : undefined;
    didInit.current = true;
    const anchor = focus ? decodePdfAnchor(focus.location) : null;
    if (!anchor && zoomAnchoredRecently.current) {
      zoomAnchoredRecently.current = false; // zoom keeps its own scroll position
      return;
    }
    requestAnimationFrame(() => {
      if (anchor) {
        goTo(anchor.p, { smooth: false, y: anchor.r[0]?.[1] });
        setPulse(focus!.id);
        setTimeout(() => setPulse(null), 2600);
      } else goTo(pageRef.current, { smooth: false });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc, base, mode, scale]);

  // scroll mode: track the current page
  useEffect(() => {
    const el = scroller.current;
    if (!el || !doc || !pageH || mode !== "scroll") return;
    const onScroll = () => {
      const n = Math.min(doc.numPages, Math.max(1, Math.floor((el.scrollTop + el.clientHeight * 0.4) / (pageH + GAP)) + 1));
      if (n !== pageRef.current) {
        setPage(n);
        reportPage(n);
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [doc, pageH, mode, reportPage]);

  // paged modes: the wheel turns pages when the page itself doesn't scroll
  useEffect(() => {
    const el = scroller.current;
    if (!el || mode === "scroll") return;
    let last = 0;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) return;
      const canScroll = el.scrollHeight > el.clientHeight + 2;
      const atTop = el.scrollTop <= 0;
      const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 2;
      if (canScroll && !(e.deltaY > 0 && atBottom) && !(e.deltaY < 0 && atTop)) return;
      if (Math.abs(e.deltaY) < 12 || Date.now() - last < 380) return;
      last = Date.now();
      step(e.deltaY > 0 ? 1 : -1);
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    return () => el.removeEventListener("wheel", onWheel);
  }, [mode, step]);

  const clampScale = useCallback((s: number) => Math.min(autoScale * MAX_ZOOM, Math.max(autoScale * MIN_ZOOM, s)), [autoScale]);
  const zoomBy = useCallback((f: number) => setView({ fit: +clampScale(scale * f).toFixed(4) }), [scale, setView, clampScale]);
  const resetZoom = useCallback(() => setView({ fit: mode === "scroll" ? "width" : "page" }), [setView, mode]);

  // ------------------------------------------------------------ Ctrl/Cmd + wheel (and pinch) zoom at the cursor
  const pagesRef = useRef<HTMLDivElement>(null);
  /** live gesture: CSS-scaled preview, committed to a real re-render after 150 ms idle */
  const gesture = useRef<{ live: number; px: number; py: number; cx: number; cy: number; page?: ReturnType<typeof pageAt>; timer?: ReturnType<typeof setTimeout> } | null>(null);
  /** set when a committed zoom must keep a point under the cursor (consumed after layout) */
  const anchored = useRef<{ px: number; py: number; cx: number; cy: number; ratio: number; page?: { n: string; fx: number; fy: number } } | null>(null);
  /** the page under a screen point, as fractions of that page (gaps between pages don't scale) */
  const pageAt = (x: number, y: number) => {
    const el = (document.elementFromPoint(x, y) as HTMLElement | null)?.closest<HTMLElement>("[data-page]");
    if (!el) return undefined;
    const b = el.getBoundingClientRect();
    return { n: el.dataset.page!, fx: (x - b.left) / b.width, fy: (y - b.top) / b.height };
  };
  const scaleRef = useRef(scale);
  scaleRef.current = scale;

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault(); // no WebView page zoom
      const pages = pagesRef.current;
      if (!pages) return;
      let g = gesture.current;
      if (!g) {
        const box = pages.getBoundingClientRect();
        g = gesture.current = { live: 1, px: e.clientX - box.left, py: e.clientY - box.top, cx: e.clientX, cy: e.clientY, page: pageAt(e.clientX, e.clientY) };
        pages.style.transformOrigin = `${g.px}px ${g.py}px`;
        pages.style.willChange = "transform";
      }
      // line/page delta modes (mouse wheels on Windows) → pixels
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const target = clampScale(scaleRef.current * g.live * Math.exp(-dy * 0.0025));
      g.live = target / scaleRef.current;
      pages.style.transform = `scale(${g.live})`;
      setZoomFlash(Date.now());
      if (g.timer) clearTimeout(g.timer);
      g.timer = setTimeout(() => {
        const done = gesture.current;
        gesture.current = null;
        if (!done || Math.abs(done.live - 1) < 0.002) {
          pages.style.transform = "";
          pages.style.willChange = "";
          return;
        }
        anchored.current = { px: done.px, py: done.py, cx: done.cx, cy: done.cy, ratio: done.live, page: done.page };
        setView({ fit: +(scaleRef.current * done.live).toFixed(4) });
      }, 150);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [clampScale, setView, doc]);

  // after the crisp re-render: drop the preview transform, then scroll so the
  // point that was under the cursor is under it again
  useLayoutEffect(() => {
    const a = anchored.current;
    const pages = pagesRef.current;
    const el = scroller.current;
    if (pages) {
      pages.style.transform = "";
      pages.style.willChange = "";
    }
    if (!a || !pages || !el) return;
    anchored.current = null;
    zoomAnchoredRecently.current = true;
    const target = a.page && pages.querySelector<HTMLElement>(`[data-page="${a.page.n}"]`);
    if (target && a.page) {
      const b = target.getBoundingClientRect();
      el.scrollLeft += b.left + a.page.fx * b.width - a.cx;
      el.scrollTop += b.top + a.page.fy * b.height - a.cy;
    } else {
      const box = pages.getBoundingClientRect();
      el.scrollLeft += box.left + a.px * a.ratio - a.cx;
      el.scrollTop += box.top + a.py * a.ratio - a.cy;
    }
  }, [scale]);

  // keyboard / button zoom anchors at the viewport centre
  const zoomAtCentre = useCallback((f: number) => {
    const el = scroller.current, pages = pagesRef.current;
    if (el && pages) {
      const v = el.getBoundingClientRect(), box = pages.getBoundingClientRect();
      const cx = v.left + v.width / 2, cy = v.top + v.height / 2;
      const next = clampScale(scale * f);
      anchored.current = { px: cx - box.left, py: cy - box.top, cx, cy, ratio: next / scale, page: pageAt(cx, cy) };
    }
    setZoomFlash(Date.now());
    zoomBy(f);
  }, [scale, clampScale, zoomBy]);

  // ------------------------------------------------------------ pan: middle-click drag or Space + drag
  const space = useRef(false);
  const [panning, setPanning] = useState(false);
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !(e.target as HTMLElement)?.closest?.("input, textarea")) {
        const el = scroller.current;
        if (el && (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2)) {
          e.preventDefault();
          space.current = true;
          setPanning(true);
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        space.current = false;
        setPanning(false);
      }
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);
  const onPanStart = (e: React.MouseEvent) => {
    if (!(e.button === 1 || (e.button === 0 && space.current))) return;
    const el = scroller.current;
    if (!el) return;
    e.preventDefault();
    const sx = e.clientX, sy = e.clientY, sl = el.scrollLeft, st = el.scrollTop;
    setPanning(true);
    const move = (m: MouseEvent) => {
      el.scrollLeft = sl - (m.clientX - sx);
      el.scrollTop = st - (m.clientY - sy);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      setPanning(space.current);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  // "145% · Reset" pill, shown briefly after zooming
  const [zoomFlash, setZoomFlash] = useState(0);
  const [showPill, setShowPill] = useState(false);
  useEffect(() => {
    if (!zoomFlash) return;
    setShowPill(true);
    const t = setTimeout(() => setShowPill(false), 1800);
    return () => clearTimeout(t);
  }, [zoomFlash]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input, textarea")) return;
      if (e.key === "Escape") { if (popover) setPopover(null); else onClose(); }
      else if ((e.metaKey || e.ctrlKey) && (e.key === "=" || e.key === "+")) { e.preventDefault(); zoomAtCentre(1.15); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "-") { e.preventDefault(); zoomAtCentre(1 / 1.15); }
      else if ((e.metaKey || e.ctrlKey) && e.key === "0") { e.preventDefault(); resetZoom(); }
      else if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); step(1); }
      else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); step(-1); }
      else if (e.key === "Home") goTo(1);
      else if (e.key === "End") goTo(numPages);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [zoomAtCentre, resetZoom, step, goTo, numPages, onClose, popover]);

  const goDest = async (dest: unknown) => {
    if (!doc) return;
    const explicit = typeof dest === "string" ? await doc.getDestination(dest) : (dest as unknown[]);
    if (!explicit) return;
    const idx = await doc.getPageIndex(explicit[0] as never);
    goTo(idx + 1);
  };

  // ------------------------------------------------------------ highlights
  const byPage = useMemo(() => {
    const m = new Map<number, { h: Highlight; a: PdfAnchor }[]>();
    for (const h of highlights) {
      const a = decodePdfAnchor(h.location);
      if (!a) continue;
      if (!m.has(a.p)) m.set(a.p, []);
      m.get(a.p)!.push({ h, a });
    }
    return m;
  }, [highlights]);

  const onMouseUp = (e: React.MouseEvent) => {
    if ((e.target as HTMLElement).closest("[data-hl-popover]")) return;
    const sel = window.getSelection();
    const pageEl = (e.target as HTMLElement).closest<HTMLElement>("[data-page]");
    if (sel && !sel.isCollapsed && sel.rangeCount) {
      const range = sel.getRangeAt(0);
      const anchorPage = (range.startContainer.parentElement ?? null)?.closest<HTMLElement>("[data-page]") ?? pageEl;
      if (!anchorPage) return;
      const n = Number(anchorPage.dataset.page);
      const box = anchorPage.getBoundingClientRect();
      const raw = [...range.getClientRects()]
        .filter((r) => r.width > 1 && r.height > 1 && r.bottom > box.top && r.top < box.bottom && r.right > box.left && r.left < box.right)
        .map((r) => [(r.left - box.left) / box.width, (r.top - box.top) / box.height, r.width / box.width, r.height / box.height] as [number, number, number, number]);
      const rects = mergeLineRects(raw);
      const text = sel.toString().replace(/\s+/g, " ").trim();
      if (!rects.length || !text) return;
      const top = Math.min(...rects.map((r) => r[1])) * box.height + box.top;
      const bottom = Math.max(...rects.map((r) => r[1] + r[3])) * box.height + box.top;
      const left = Math.min(...rects.map((r) => r[0]));
      const right = Math.max(...rects.map((r) => r[0] + r[2]));
      setPending({ page: n, rects, text });
      setPopover({ x: box.left + ((left + right) / 2) * box.width, top, bottom, text });
      return;
    }
    // plain click: did it land on an existing highlight?
    if (!pageEl) { setPopover(null); return; }
    const n = Number(pageEl.dataset.page);
    const box = pageEl.getBoundingClientRect();
    const x = (e.clientX - box.left) / box.width;
    const y = (e.clientY - box.top) / box.height;
    const hit = byPage.get(n)?.find(({ a }) => a.r.some(([rx, ry, rw, rh]) => x >= rx && x <= rx + rw && y >= ry && y <= ry + rh));
    if (hit) {
      const r0 = hit.a.r[0];
      const top = Math.min(...hit.a.r.map((r) => r[1])) * box.height + box.top;
      const bottom = Math.max(...hit.a.r.map((r) => r[1] + r[3])) * box.height + box.top;
      setPending(null);
      setPopover({ x: box.left + (r0[0] + r0[2] / 2) * box.width, top, bottom, text: hit.h.text, id: hit.h.id, color: hit.h.color, note: hit.h.note });
    } else setPopover(null);
  };

  const clearSelection = () => window.getSelection()?.removeAllRanges();

  const create = async (color: string, note?: string | null) => {
    if (!pending) return;
    const anchor: PdfAnchor = { p: pending.page, r: pending.rects.map((r) => r.map((v) => +v.toFixed(5)) as [number, number, number, number]) };
    const h = await api.addHighlight({
      bookId: open.bookId, fileId: open.fileId, location: encodePdfAnchor(anchor), text: pending.text, color, note: note ?? null,
      position: pending.page + (anchor.r[0]?.[1] ?? 0), chapter: `Page ${pending.page}`,
    });
    setHighlights((hs) => [...hs, h]);
    setPending(null);
    clearSelection();
  };

  const edit = async (id: number, patch: { color?: string; note?: string | null }) => {
    const cur = highlights.find((h) => h.id === id);
    if (!cur) return;
    const note = patch.note !== undefined ? patch.note : cur.note;
    await api.updateHighlight(id, note, patch.color ?? null);
    setHighlights((hs) => hs.map((h) => (h.id === id ? { ...h, note, color: patch.color ?? h.color, updated: Date.now() } : h)));
    setPopover((p) => (p && p.id === id ? { ...p, note, color: patch.color ?? p.color } : p));
  };

  const remove = async (id: number) => {
    await api.deleteHighlight(id);
    setHighlights((hs) => hs.filter((h) => h.id !== id));
    setPopover(null);
  };

  const jumpTo = (h: Highlight) => {
    const a = decodePdfAnchor(h.location);
    if (!a) return;
    goTo(a.p, { y: a.r[0]?.[1] });
    setPulse(h.id);
    setTimeout(() => setPulse(null), 2600);
  };

  // ------------------------------------------------------------ render
  const bg = invert ? "#0e1116" : "#3a3f47";
  const renderOutline = (items: OutlineItem[], depth = 0): React.ReactNode =>
    items.map((o, i) => (
      <div key={i}>
        <button onClick={() => { goDest(o.dest); setPanel(null); }} className="block w-full truncate rounded-lg px-3 py-1.5 text-left text-[13px] hover:bg-white/5" style={{ paddingLeft: 12 + depth * 14 }}>{o.title}</button>
        {o.items?.length ? renderOutline(o.items, depth + 1) : null}
      </div>
    ));

  const pageProps = (n: number) => ({
    doc: doc!, n, scale, invert, size: sizeOf(n),
    marks: byPage.get(n) ?? [], pulse,
  });

  const shownLabel = mode === "spread" && spread.length === 2 ? `Pages ${spread[0]}–${spread[1]} of ${numPages}` : `Page ${page} of ${numPages}`;

  return (
    <ReaderChrome
      title={meta?.title ?? "PDF"}
      onClose={onClose}
      bg={bg}
      fg="#e6e9ee"
      chrome="rgba(17,23,32,0.88)"
      pinned={panel === "outline"}
      aside={panel === "notes" ? (
        <HighlightOutline highlights={highlights} onJump={jumpTo} onClose={() => setPanel(null)} fg="#e6e9ee" bg="rgba(17,23,32,0.0)" />
      ) : null}
      tools={
        <>
          {outline.length > 0 && <ToolBtn label="Outline" onClick={() => setPanel(panel === "outline" ? null : "outline")} active={panel === "outline"}><List size={17} /></ToolBtn>}
          <ToolBtn label="Highlights & Notes" onClick={() => setPanel(panel === "notes" ? null : "notes")} active={panel === "notes"}><Highlighter size={17} /></ToolBtn>
          <span className="mx-1 h-5 w-px bg-white/15" />
          <ToolBtn label="Single page" onClick={() => setView({ mode: "single", fit: typeof fit === "number" ? "page" : fit })} active={mode === "single"}><RectangleVertical size={17} /></ToolBtn>
          <ToolBtn label="Two-page spread" onClick={() => setView({ mode: "spread", fit: "page" })} active={mode === "spread"}><BookOpen size={17} /></ToolBtn>
          <ToolBtn label="Continuous scroll" onClick={() => setView({ mode: "scroll", fit: typeof fit === "number" ? fit : "width" })} active={mode === "scroll"}><Rows3 size={17} /></ToolBtn>
          {mode === "spread" && (
            <button onClick={() => setView({ coverAlone: !coverAlone })} title="Show page 1 on its own"
              className={`rounded-lg px-2 py-1 text-[11.5px] font-medium transition-colors hover:bg-black/10 ${coverAlone ? "bg-black/20 opacity-100" : "opacity-70"}`}>
              Separate cover
            </button>
          )}
          <span className="mx-1 h-5 w-px bg-white/15" />
          <ToolBtn label="Fit width" onClick={() => setView({ fit: "width" })} active={fit === "width"}><MoveHorizontal size={17} /></ToolBtn>
          <ToolBtn label="Fit page" onClick={() => setView({ fit: "page" })} active={fit === "page"}><Maximize size={16} /></ToolBtn>
          <ToolBtn label="Zoom out" onClick={() => zoomAtCentre(1 / 1.15)}><ZoomOut size={17} /></ToolBtn>
          <span className="w-11 text-center text-xs tabular-nums opacity-70">{Math.round(scale * 100)}%</span>
          <ToolBtn label="Zoom in" onClick={() => zoomAtCentre(1.15)}><ZoomIn size={17} /></ToolBtn>
          <ToolBtn label={invert ? "Light pages" : "Dark mode (invert)"} onClick={() => setSetting("pdfInvert", !invert)} active={invert}>{invert ? <Sun size={17} /> : <Moon size={17} />}</ToolBtn>
        </>
      }
      bottomLeft={doc ? shownLabel : " "}
      bottomRight={doc ? `${Math.round(((page - 1) / Math.max(1, numPages - 1)) * 100)}%` : ""}
    >
      <div ref={viewport} className="group absolute inset-0" onMouseUp={onMouseUp}>
        {error && <div className="p-10 text-center text-sm opacity-70">Couldn’t open this PDF: {error}</div>}
        {!doc && !error && <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin opacity-60" /></div>}

        <div ref={scroller} onMouseDown={onPanStart} className={`absolute inset-0 overflow-auto ${panning ? "cursor-grab select-none active:cursor-grabbing" : ""}`}>
          {doc && base && mode === "scroll" && (
            <div ref={pagesRef} className="relative mx-auto my-1.5" style={{ width: base.w * scale, height: numPages * (pageH + GAP) }}>
              {Array.from({ length: numPages }, (_, i) => i + 1)
                .filter((n) => Math.abs(n - page) <= 3)
                .map((n) => (
                  <div key={n} className="absolute left-0" style={{ top: (n - 1) * (pageH + GAP) }}>
                    <PdfPage {...pageProps(n)} size={{ w: base.w, h: base.h }} />
                  </div>
                ))}
            </div>
          )}
          {doc && base && mode !== "scroll" && (
            <div className="flex min-h-full min-w-full items-center justify-center" style={{ padding: `${PAD_Y / 2}px ${PAD_X / 2}px`, width: "max-content" }}>
              <div ref={pagesRef} className="flex items-start" style={{ gap: SPREAD_GAP }}>
                {spread.map((n) => <PdfPage key={n} {...pageProps(n)} />)}
              </div>
            </div>
          )}
        </div>

        <AnimatePresence>
          {doc && showPill && Math.abs(scale / autoScale - 1) > 0.01 && (
            <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }}
              className="absolute bottom-12 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/70 px-3.5 py-1.5 text-xs text-white shadow-lg backdrop-blur"
              onMouseEnter={() => setZoomFlash(Date.now())}>
              <span className="tabular-nums">{Math.round((scale / autoScale) * 100)}%</span>
              <span className="opacity-40">·</span>
              <button onClick={resetZoom} className="font-medium text-[var(--theme-accent)] hover:underline">Reset</button>
            </motion.div>
          )}
        </AnimatePresence>
        {doc && mode !== "scroll" && (
          <>
            <button onClick={() => step(-1)} disabled={spread[0] <= 1} aria-label="Previous page"
              className="absolute left-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/30 p-2 opacity-0 transition-opacity hover:opacity-90 disabled:hidden group-hover:opacity-50">
              <ChevronLeft size={22} />
            </button>
            <button onClick={() => step(1)} disabled={spread[spread.length - 1] >= numPages} aria-label="Next page"
              className="absolute right-2 top-1/2 z-10 -translate-y-1/2 rounded-full bg-black/30 p-2 opacity-0 transition-opacity hover:opacity-90 disabled:hidden group-hover:opacity-50">
              <ChevronRight size={22} />
            </button>
          </>
        )}
      </div>

      {popover && (
        <HighlightPopover
          key={popover.id ?? "new"}
          target={popover}
          onPick={(color, note) => (popover.id != null ? edit(popover.id, { color }) : create(color, note))}
          onNote={(note) => popover.id != null && edit(popover.id, { note })}
          onDelete={popover.id != null ? () => remove(popover.id!) : undefined}
          onClose={() => { setPopover(null); setPending(null); }}
        />
      )}

      <Panel open={panel === "outline"} onClose={() => setPanel(null)} bg="#111720" fg="#e6e9ee">
        <div className="border-b border-white/10 px-5 py-4 text-sm font-semibold">Outline</div>
        <div className="flex-1 overflow-y-auto p-2">{renderOutline(outline)}</div>
      </Panel>
    </ReaderChrome>
  );
}

const PdfPage = memo(function PdfPage({ doc, n, scale, size, invert, marks, pulse }: {
  doc: PDFDocumentProxy; n: number; scale: number; size: Size; invert: boolean;
  marks: { h: Highlight; a: PdfAnchor }[]; pulse: number | null;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const width = size.w * scale;
  const height = size.h * scale;

  useEffect(() => {
    let cancelled = false;
    let renderTask: ReturnType<PDFPageProxy["render"]> | null = null;
    let textLayer: pdfjs.TextLayer | null = null;
    const canvas = canvasRef.current;
    (async () => {
      const p = await doc.getPage(n);
      if (cancelled || !canvas) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const vp = p.getViewport({ scale });
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = `${vp.width}px`;
      canvas.style.height = `${vp.height}px`;
      renderTask = p.render({ canvas, canvasContext: canvas.getContext("2d")!, viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined });
      await renderTask.promise.catch(() => {});
      if (cancelled || !textRef.current) return;
      // selectable, aligned text layer for highlighting & copying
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
      // free GPU/bitmap memory promptly when pages scroll out of view
      if (canvas) { canvas.width = 0; canvas.height = 0; }
    };
  }, [doc, n, scale]);

  return (
    <div data-page={n} className="relative shrink-0 overflow-hidden rounded-sm bg-white shadow-[0_10px_40px_-10px_rgba(0,0,0,0.6)]" style={{ width, height }}>
      <canvas ref={canvasRef} className="block" style={invert ? { filter: "invert(0.9) hue-rotate(180deg) brightness(1.05)" } : undefined} />
      <div className="pointer-events-none absolute inset-0" aria-hidden>
        {marks.map(({ h, a }) => (
          <div key={h.id}>
            {a.r.map(([x, y, w, hh], i) => (
              <div key={i} className={`absolute rounded-[2px] ${pulse === h.id ? "folio-hl-pulse" : ""}`}
                style={{
                  left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${hh * 100}%`,
                  background: hlColor(h.color), opacity: invert ? 0.42 : 0.38, mixBlendMode: invert ? "screen" : "multiply",
                }} />
            ))}
            {h.note && a.r[0] && (
              <div className="absolute grid h-4 w-4 -translate-y-1/2 place-items-center rounded-full shadow"
                title={h.note}
                style={{ left: `calc(${Math.min(0.985, a.r[0][0] + a.r[0][2]) * 100}% - 4px)`, top: `${a.r[0][1] * 100}%`, background: hlColor(h.color) }}>
                <StickyNote size={9} className="text-black/70" />
              </div>
            )}
          </div>
        ))}
      </div>
      <div ref={textRef} className="textLayer absolute inset-0" />
    </div>
  );
});
