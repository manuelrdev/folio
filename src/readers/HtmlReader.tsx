import { ChevronLeft, ChevronRight, Highlighter, Loader2, Type } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useReadingSession } from "../hooks/useReadingSession";
import { api } from "../lib/api";
import { useLibrary } from "../store/library";
import type { OpenReader } from "../store/reader";
import { useSettings } from "../store/settings";
import { Panel, ReaderChrome, ToolBtn } from "./ReaderChrome";
import { FONTS, READER_THEMES } from "./themes";
import { TypographyPanel } from "./TypographyPanel";

/** Paginated reader for formats converted to HTML in Rust (MOBI / AZW3 / FB2), using CSS columns. */
export function HtmlReader({ open, onClose }: { open: OpenReader; onClose: () => void }) {
  const meta = useLibrary((s) => s.byId.get(open.bookId));
  const patchBook = useLibrary((s) => s.patchBook);
  const prefs = useSettings((s) => s.reader);
  const theme = READER_THEMES[prefs.theme];
  const [html, setHtml] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [panel, setPanel] = useState<null | "type">(null);
  const [page, setPage] = useState(0);
  const [pages, setPages] = useState(1);
  const [box, setBox] = useState({ w: 800, h: 600 });
  const viewport = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const progressRef = useRef(open.progress);
  const [sel, setSel] = useState<{ text: string; x: number; y: number } | null>(null);
  const scrollMode = prefs.layout === "scroll";
  const spread = prefs.layout === "spread" && box.w > 900;

  useReadingSession(open.bookId, open.fileId, () => progressRef.current);

  useEffect(() => {
    api.getHtmlContent(open.fileId).then(setHtml).catch((e) => setError(String(e)));
  }, [open.fileId]);

  useLayoutEffect(() => {
    const el = viewport.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const gap = prefs.margin * 2;
  const colW = spread ? (box.w - gap) / 2 : box.w;
  const step = box.w + gap;

  // measure pages after layout / typography changes, keeping relative position
  useLayoutEffect(() => {
    if (!content.current || !html || scrollMode) return;
    const total = Math.max(1, Math.ceil((content.current.scrollWidth + gap) / step));
    setPages(total);
    setPage(Math.min(total - 1, Math.round(progressRef.current * (total - 1))));
  }, [html, box, prefs.fontSize, prefs.lineHeight, prefs.font, prefs.margin, prefs.layout, scrollMode, gap, step]);

  const persist = useCallback((p: number) => {
    progressRef.current = p;
    api.saveProgress(open.fileId, p, p.toFixed(5)).catch(() => {});
    patchBook(open.bookId, { progress: p, lastOpened: Date.now() });
  }, [open.fileId, open.bookId, patchBook]);

  useEffect(() => {
    if (scrollMode || !html) return;
    const t = setTimeout(() => persist(pages <= 1 ? 1 : page / (pages - 1)), 500);
    return () => clearTimeout(t);
  }, [page, pages, scrollMode, html, persist]);

  const next = useCallback(() => setPage((p) => Math.min(pages - 1, p + 1)), [pages]);
  const prev = useCallback(() => setPage((p) => Math.max(0, p - 1)), []);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (scrollMode) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") next();
      else if (e.key === "ArrowLeft" || e.key === "PageUp") prev();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [next, prev, onClose, scrollMode]);

  useEffect(() => {
    if (!html || !scrollMode || !viewport.current) return;
    const el = viewport.current;
    el.scrollTop = progressRef.current * (el.scrollHeight - el.clientHeight);
    let t: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      if (t) clearTimeout(t);
      t = setTimeout(() => persist(el.scrollTop / Math.max(1, el.scrollHeight - el.clientHeight)), 500);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [html, scrollMode, persist]);

  const onMouseUp = () => {
    const s = window.getSelection();
    const text = s?.toString().trim();
    if (!s || !text || s.rangeCount === 0) return setSel(null);
    const r = s.getRangeAt(0).getBoundingClientRect();
    setSel({ text, x: r.left + r.width / 2, y: r.top });
  };
  const saveHighlight = async () => {
    if (!sel) return;
    await api.addHighlight({ bookId: open.bookId, fileId: open.fileId, location: `pos:${progressRef.current.toFixed(5)}`, text: sel.text, color: "yellow" });
    window.getSelection()?.removeAllRanges();
    setSel(null);
  };

  const font = prefs.font === "original" ? FONTS.serif.css : FONTS[prefs.font]?.css;
  const pct = scrollMode ? progressRef.current : pages <= 1 ? 1 : page / (pages - 1);

  return (
    <ReaderChrome
      title={meta?.title ?? "Reading"}
      onClose={onClose}
      bg={theme.bg}
      fg={theme.fg}
      chrome={theme.chrome}
      pinned={!!panel}
      tools={<ToolBtn label="Typography" onClick={() => setPanel(panel ? null : "type")} active={!!panel}><Type size={17} /></ToolBtn>}
      bottomLeft={scrollMode ? " " : `Page ${page + 1} of ${pages}`}
      bottomRight={`${Math.round(pct * 100)}%`}
    >
      <div className="absolute inset-0 flex pt-14">
        {!scrollMode && <button onClick={prev} className="z-10 flex w-14 shrink-0 items-center justify-center opacity-0 hover:opacity-60" aria-label="Previous page"><ChevronLeft size={28} /></button>}
        <div
          ref={viewport}
          className={`relative min-w-0 flex-1 ${scrollMode ? "overflow-y-auto" : "overflow-hidden"}`}
          style={{ margin: scrollMode ? 0 : `0 ${prefs.margin / 2}px 12px` }}
          onMouseUp={onMouseUp}
        >
          {html === null && !error && <div className="flex h-full items-center justify-center"><Loader2 className="animate-spin opacity-50" /></div>}
          {error && <div className="p-10 text-center text-sm opacity-70">Couldn’t open this book: {error}</div>}
          {html !== null && (
            <div
              ref={content}
              className="reader-html"
              style={{
                fontFamily: font,
                fontSize: prefs.fontSize,
                lineHeight: prefs.lineHeight,
                textAlign: prefs.align,
                hyphens: "auto",
                ...(scrollMode
                  ? { maxWidth: 720, margin: "0 auto", padding: "24px 24px 120px" }
                  : {
                      height: box.h,
                      columnWidth: colW,
                      columnGap: gap,
                      columnFill: "auto",
                      transform: `translateX(${-page * step}px)`,
                      transition: "transform 380ms cubic-bezier(0.22, 1, 0.36, 1)",
                    }),
              }}
              dangerouslySetInnerHTML={{ __html: html }}
            />
          )}
        </div>
        {!scrollMode && <button onClick={next} className="z-10 flex w-14 shrink-0 items-center justify-center opacity-0 hover:opacity-60" aria-label="Next page"><ChevronRight size={28} /></button>}
      </div>
      {sel && (
        <button onClick={saveHighlight} className="fixed z-50 flex -translate-x-1/2 -translate-y-full items-center gap-1.5 rounded-full bg-[#111720] px-3 py-1.5 text-xs text-white shadow-xl"
          style={{ left: sel.x, top: sel.y - 8 }}>
          <Highlighter size={13} /> Save highlight
        </button>
      )}
      <Panel open={panel === "type"} side="right" onClose={() => setPanel(null)} bg={theme.bg} fg={theme.fg}>
        <div className="border-b border-black/10 px-5 py-4 text-sm font-semibold">Typography</div>
        <TypographyPanel />
      </Panel>
    </ReaderChrome>
  );
}
