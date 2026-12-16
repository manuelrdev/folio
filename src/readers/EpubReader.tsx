/* eslint-disable @typescript-eslint/no-explicit-any */
import ePub from "epubjs";
import { BookOpen, Bookmark as BookmarkIcon, ChevronLeft, ChevronRight, Highlighter, List, Loader2, RectangleVertical, Rows3, Search, StickyNote, Type, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReadingSession } from "../hooks/useReadingSession";
import { api } from "../lib/api";
import { readerControls } from "../lib/e2e";
import { fileSrc } from "../lib/platform";
import { hlColor } from "../lib/highlights";
import type { Highlight } from "../lib/types";
import { useLibrary } from "../store/library";
import type { OpenReader } from "../store/reader";
import { useSettings } from "../store/settings";
import { HighlightOutline } from "./HighlightOutline";
import { HighlightPopover, type PopoverTarget } from "./HighlightPopover";
import { Panel, ReaderChrome, ToolBtn } from "./ReaderChrome";
import { READER_THEMES, readerCss } from "./themes";
import { TypographyPanel } from "./TypographyPanel";

const hlStyle = (color: string) => ({ fill: hlColor(color), "fill-opacity": "0.38", "mix-blend-mode": "multiply" });

interface TocItem {
  label: string;
  href: string;
  subitems?: TocItem[];
}

export function EpubReader({ open, onClose }: { open: OpenReader; onClose: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const bookRef = useRef<any>(null);
  const rendRef = useRef<any>(null);
  const progressRef = useRef(open.progress);
  const prefs = useSettings((s) => s.reader);
  const theme = READER_THEMES[prefs.theme];
  const meta = useLibrary((s) => s.byId.get(open.bookId));
  const patchBook = useLibrary((s) => s.patchBook);

  const [loading, setLoading] = useState(true);
  /** epub.js is really showing two pages side by side (not a centred cover, not too narrow) */
  const [twoUp, setTwoUp] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [toc, setToc] = useState<TocItem[]>([]);
  const [panel, setPanel] = useState<null | "toc" | "type" | "search" | "notes">(null);
  const [loc, setLoc] = useState<{ page: number; total: number; pct: number; chapter: string }>({ page: 0, total: 0, pct: open.progress, chapter: "" });
  const [selection, setSelection] = useState<{ cfi: string; text: string; position: number } | null>(null);
  const [popover, setPopover] = useState<PopoverTarget | null>(null);
  const [noteDots, setNoteDots] = useState<{ id: number; x: number; y: number; color: string; note: string }[]>([]);
  const markClicked = useRef(0);
  const hlRef = useRef<Highlight[]>([]);
  const [footnote, setFootnote] = useState<{ html: string; x: number; y: number } | null>(null);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<{ cfi: string; excerpt: string }[] | null>(null);
  const [searching, setSearching] = useState(false);

  useReadingSession(open.bookId, open.fileId, () => progressRef.current);

  // ------------------------------------------------------------ load book
  useEffect(() => {
    let destroyed = false;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let resizeObs: ResizeObserver | null = null;
    (async () => {
      try {
        const buf = await (await fetch(fileSrc(open.path)!)).arrayBuffer();
        if (destroyed) return;
        const book = (ePub as any)(buf);
        bookRef.current = book;
        const s = useSettings.getState().reader;
        const rendition = book.renderTo(host.current!, {
          width: "100%",
          height: "100%",
          flow: s.layout === "scroll" ? "scrolled-doc" : "paginated",
          spread: s.layout === "spread" ? "auto" : "none",
          minSpreadWidth: 900,
          manager: s.layout === "scroll" ? "continuous" : "default",
          allowScriptedContent: false,
        });
        rendRef.current = rendition;
        applyTheme(rendition);
        // re-layout when the viewport changes (window resize, docked outline, fullscreen)
        let rt: ReturnType<typeof setTimeout> | null = null;
        resizeObs = new ResizeObserver(() => {
          if (rt) clearTimeout(rt);
          rt = setTimeout(() => {
            const el = host.current;
            if (!el || destroyed) return;
            try { rendition.resize(el.clientWidth, el.clientHeight); } catch { /* not ready */ }
          }, 120);
        });
        resizeObs.observe(host.current!);

        rendition.on("relocated", (location: any) => {
          const cfi = location.start.cfi;
          const view = rendition.manager?.views?.first?.();
          setTwoUp(rendition.manager?.layout?.divisor === 2 && !view?.contents?.document?.documentElement?.hasAttribute("data-folio-image-page"));
          const total = book.locations.length();
          const pct = total ? book.locations.percentageFromCfi(cfi) : location.start.percentage ?? progressRef.current;
          const page = total ? book.locations.locationFromCfi(cfi) + 1 : location.start.displayed.page;
          const chapter = book.navigation?.get(location.start.href)?.label?.trim() ?? "";
          const p = location.atEnd ? 1 : pct;
          progressRef.current = p;
          setLoc({ page, total: total || location.start.displayed.total, pct: p, chapter });
          if (saveTimer) clearTimeout(saveTimer);
          saveTimer = setTimeout(() => {
            api.saveProgress(open.fileId, p, cfi).catch(() => {});
            patchBook(open.bookId, { progress: p, lastOpened: Date.now() });
          }, 800);
        });
        rendition.on("selected", (cfiRange: string, contents: any) => {
          const range: Range = contents.range(cfiRange);
          const box = rangeBox(range, contents.document);
          if (!box) return;
          // reading-order key: spine position, then character offset within the section
          let offset = 0;
          try {
            const pre = contents.document.createRange();
            pre.setStart(contents.document.body, 0);
            pre.setEnd(range.startContainer, range.startOffset);
            offset = Math.min(999_999, pre.toString().length);
          } catch { /* ignore */ }
          const spinePos = book.spine.get(cfiRange)?.index ?? 0;
          const text = range.toString().replace(/\s+/g, " ").trim();
          if (!text) return;
          setSelection({ cfi: cfiRange, text, position: spinePos * 1_000_000 + offset });
          setPopover({ ...box, text });
        });
        rendition.on("markClicked", (cfiRange: string, data: any, contents: any) => {
          markClicked.current = Date.now();
          const h = hlRef.current.find((x) => x.id === Number(data?.id));
          if (!h) return;
          let box: ReturnType<typeof rangeBox> = null;
          try { box = rangeBox(contents.range(cfiRange), contents.document); } catch { /* ignore */ }
          if (!box) return;
          setSelection(null);
          setPopover({ ...box, text: h.text, id: h.id, color: h.color, note: h.note });
        });
        rendition.on("keyup", (e: KeyboardEvent) => onKey(e));
        rendition.on("click", () => {
          setTimeout(() => {
            if (Date.now() - markClicked.current < 300) return;
            const sel = rendition.getContents?.()?.some?.((c: any) => !c.window.getSelection()?.isCollapsed);
            if (!sel) { setSelection(null); setPopover(null); }
            setFootnote(null);
          }, 0);
        });
        // Image-only pages (covers, plates) are one centred page, never the left half of a
        // spread with an empty right half.
        rendition.hooks.content.register((contents: any) => {
          const doc: Document = contents.document;
          const text = (doc.body?.textContent ?? "").replace(/\s+/g, "");
          if (text.length > 0 || !doc.querySelector("img, svg, image")) return;
          doc.documentElement.setAttribute("data-folio-image-page", "");
          const style = doc.createElement("style");
          style.textContent = `
            html[data-folio-image-page] { column-count: 1 !important; column-width: auto !important; }
            html[data-folio-image-page] body { margin: 0 !important; padding: 0 !important; height: 100vh !important;
              display: flex !important; align-items: center !important; justify-content: center !important; }
            html[data-folio-image-page] body, html[data-folio-image-page] body * { text-align: center !important; }
            html[data-folio-image-page] body > * { height: 100% !important; width: 100% !important; margin: 0 !important; }
            html[data-folio-image-page] svg, html[data-folio-image-page] img {
              display: block !important; margin: 0 auto !important; width: 100% !important; height: 100% !important;
              max-width: 100% !important; max-height: 100% !important; object-fit: contain !important; }`;
          doc.head.appendChild(style);
        });
        // clickable footnotes: show noterefs in a popover instead of navigating away
        // Ctrl/Cmd + wheel (or pinch) inside the page: text size instead of WebView zoom
        rendition.hooks.content.register((contents: any) => {
          (contents.document as Document).addEventListener("wheel", epubWheelZoom, { passive: false });
        });
        rendition.hooks.content.register((contents: any) => {
          const doc: Document = contents.document;
          doc.querySelectorAll("a[href]").forEach((a) => {
            const type = a.getAttribute("epub:type") || a.getAttributeNS("http://www.idpf.org/2007/ops", "type") || "";
            const href = a.getAttribute("href") || "";
            const looksLikeNote = type.includes("noteref") || /^\[?\d{1,3}\]?$/.test((a.textContent || "").trim()) || a.closest("sup");
            if (!looksLikeNote || !href.includes("#")) return;
            a.addEventListener("click", async (ev) => {
              ev.preventDefault();
              ev.stopPropagation();
              const [file, id] = href.split("#");
              let target: Element | null = null;
              if (!file) target = doc.getElementById(id);
              else {
                const clean = decodeURIComponent(file).replace(/^(\.\.\/|\.\/)+/, "");
                const section = book.spine.get(file) ?? book.spine.get(clean) ??
                  (book.spine.spineItems as any[]).find((s) => s.href?.endsWith(clean));
                if (section) {
                  const sdoc = await section.load(book.load.bind(book));
                  target = (sdoc.ownerDocument ?? sdoc).getElementById?.(id) ?? sdoc.querySelector?.(`#${CSS.escape(id)}`);
                }
              }
              if (target) {
                const r = (a as HTMLElement).getBoundingClientRect();
                const frames = [...host.current!.querySelectorAll("iframe")];
                const own = frames.find((f) => f.contentDocument === doc)?.getBoundingClientRect();
                const block = target.closest("aside, li, p, div") ?? target;
                setFootnote({ html: block.innerHTML, x: (own?.left ?? 0) + r.left, y: (own?.top ?? 0) + r.bottom });
              } else {
                rendition.display(href);
              }
            });
          });
        });

        await book.ready;
        setToc(book.navigation?.toc ?? []);
        const focus = open.focusHighlight;
        await rendition.display(focus?.location || open.location || undefined);
        setLoading(false);

        // existing highlights (this file's CFIs only)
        const hs = (await api.listHighlights(open.bookId)).filter((h) => h.location.startsWith("epubcfi") && (h.fileId === open.fileId || h.fileId == null));
        setHighlights(hs);
        for (const h of hs) {
          try {
            rendition.annotations.highlight(h.location, { id: h.id }, undefined, "folio-hl", hlStyle(h.color));
          } catch { /* invalid cfi */ }
        }
        if (focus) setTimeout(() => pulseMark(focus.id), 250);

        // generate locations in the background for accurate page numbers
        const generate = () => book.locations.generate(1200).then(() => {
          if (destroyed) return;
          const cur = rendition.currentLocation?.();
          if (cur?.start) rendition.emit("relocated", cur);
          const pages = book.locations.length();
          if (pages && !meta?.pageCount) api.updateBook(open.bookId, { pageCount: Math.round(pages) }).catch(() => {});
        });
        if ("requestIdleCallback" in window) (window as any).requestIdleCallback(generate);
        else setTimeout(generate, 400);
      } catch (e) {
        setError(String(e));
        setLoading(false);
      }
    })();
    return () => {
      destroyed = true;
      resizeObs?.disconnect();
      if (saveTimer) clearTimeout(saveTimer);
      api.saveProgress(open.fileId, progressRef.current, rendRef.current?.currentLocation?.()?.start?.cfi ?? open.location).catch(() => {});
      try {
        bookRef.current?.destroy();
      } catch { /* ignore */ }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open.path, prefs.layout]);

  // ------------------------------------------------------------ typography
  function applyTheme(r: any) {
    const p = useSettings.getState().reader;
    r.themes.default(readerCss(p));
    r.themes.fontSize(`${p.fontSize}px`);
  }
  useEffect(() => {
    const r = rendRef.current;
    if (!r) return;
    applyTheme(r);
    // re-layout so pagination honours new metrics
    const cfi = r.currentLocation?.()?.start?.cfi;
    if (cfi) r.display(cfi);
  }, [prefs.theme, prefs.font, prefs.fontSize, prefs.lineHeight, prefs.align]);

  const next = () => rendRef.current?.next();
  const prev = () => rendRef.current?.prev();
  useEffect(() => {
    readerControls.next = next;
    readerControls.prev = prev;
    readerControls.state = () => {
      const r = rendRef.current;
      const c = r?.manager?.container as HTMLElement | undefined;
      const cur = r?.currentLocation?.();
      return { scrollLeft: c?.scrollLeft, scrollWidth: c?.scrollWidth, width: c?.offsetWidth, delta: r?.manager?.layout?.delta, spread: r?.manager?.layout?.divisor, start: cur?.start?.href, page: cur?.start?.displayed?.page, total: cur?.start?.displayed?.total, views: r?.manager?.views?.length };
    };
    return () => {
      readerControls.next = readerControls.prev = readerControls.state = undefined;
    };
  });
  function onKey(e: KeyboardEvent) {
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    if ((e.target as HTMLElement)?.tagName === "TEXTAREA") return;
    if (e.key === "ArrowRight" || e.key === "PageDown" || (e.key === " " && !e.shiftKey)) next();
    else if (e.key === "ArrowLeft" || e.key === "PageUp" || (e.key === " " && e.shiftKey)) prev();
    else if (e.key === "Escape") onClose();
  }
  useEffect(() => {
    window.addEventListener("keyup", onKey);
    return () => window.removeEventListener("keyup", onKey);
  });

  hlRef.current = highlights;

  const clearDomSelection = () => rendRef.current?.getContents?.().forEach((c: any) => c.window.getSelection()?.removeAllRanges());

  const addHighlight = async (color: string, note?: string | null) => {
    if (!selection) return;
    const h = await api.addHighlight({
      bookId: open.bookId, fileId: open.fileId, location: selection.cfi, text: selection.text, color, note: note ?? null,
      position: selection.position, chapter: loc.chapter || null,
    });
    rendRef.current?.annotations.highlight(selection.cfi, { id: h.id }, undefined, "folio-hl", hlStyle(color));
    setHighlights((hs) => [...hs, h]);
    setSelection(null);
    clearDomSelection();
  };

  const editHighlight = async (id: number, patch: { color?: string; note?: string | null }) => {
    const cur = highlights.find((h) => h.id === id);
    if (!cur) return;
    const note = patch.note !== undefined ? patch.note : cur.note;
    await api.updateHighlight(id, note, patch.color ?? null);
    if (patch.color && patch.color !== cur.color) {
      const r = rendRef.current;
      try {
        r?.annotations.remove(cur.location, "highlight");
        r?.annotations.highlight(cur.location, { id }, undefined, "folio-hl", hlStyle(patch.color));
      } catch { /* ignore */ }
    }
    setHighlights((hs) => hs.map((h) => (h.id === id ? { ...h, note, color: patch.color ?? h.color, updated: Date.now() } : h)));
    setPopover((p) => (p && p.id === id ? { ...p, note, color: patch.color ?? p.color } : p));
  };

  const removeHighlight = async (id: number) => {
    const cur = highlights.find((h) => h.id === id);
    await api.deleteHighlight(id);
    try { if (cur) rendRef.current?.annotations.remove(cur.location, "highlight"); } catch { /* ignore */ }
    setHighlights((hs) => hs.filter((h) => h.id !== id));
    setPopover(null);
  };

  const pulseMark = useCallback((id: number) => {
    const marks = host.current?.querySelectorAll(`g[data-id="${id}"]`);
    marks?.forEach((m) => {
      m.classList.add("folio-hl-pulse");
      setTimeout(() => m.classList.remove("folio-hl-pulse"), 2600);
    });
  }, []);

  const jumpToHighlight = async (h: Highlight) => {
    await rendRef.current?.display(h.location);
    setTimeout(() => pulseMark(h.id), 200);
  };

  // note indicator dots next to highlights that carry a note (recomputed per page)
  const placeNoteDots = useCallback(() => {
    const r = rendRef.current;
    const root = host.current?.getBoundingClientRect();
    if (!r || !root) return setNoteDots([]);
    const out: typeof noteDots = [];
    for (const h of hlRef.current) {
      if (!h.note) continue;
      for (const c of r.getContents?.() ?? []) {
        try {
          const range: Range = c.range(h.location);
          if (!range) continue;
          const box = rangeBox(range, c.document);
          if (!box || box.right < root.left || box.left > root.right) continue;
          out.push({ id: h.id, x: Math.min(box.right + 2, root.right - 8), y: box.top, color: h.color, note: h.note });
          break;
        } catch { /* not in this view */ }
      }
    }
    setNoteDots(out);
  }, []);
  useEffect(() => {
    const t = setTimeout(placeNoteDots, 60);
    return () => clearTimeout(t);
  }, [highlights, loc.page, loc.pct, panel, placeNoteDots]);

  const runSearch = async () => {
    const q = query.trim();
    const book = bookRef.current;
    if (!q || !book) return;
    setSearching(true);
    const out: { cfi: string; excerpt: string }[] = [];
    for (const item of book.spine.spineItems as any[]) {
      try {
        await item.load(book.load.bind(book));
        out.push(...item.find(q));
        item.unload();
      } catch { /* skip */ }
      if (out.length > 200) break;
    }
    setResults(out);
    setSearching(false);
  };

  const pad = prefs.layout === "scroll" ? 0 : prefs.margin;
  const setLayout = (layout: typeof prefs.layout) => useSettings.getState().set("reader", { ...useSettings.getState().reader, layout });
  const bookmarkHere = async () => {
    const cfi = rendRef.current?.currentLocation?.()?.start?.cfi;
    if (cfi) await api.addBookmark(open.bookId, open.fileId, cfi, loc.chapter || null);
  };

  const tocTree = useMemo(() => {
    const render = (items: TocItem[], depth = 0): React.ReactNode =>
      items.map((t) => (
        <div key={t.href + t.label}>
          <button onClick={() => { rendRef.current?.display(t.href); setPanel(null); }}
            className="block w-full truncate rounded-lg px-3 py-2 text-left text-[13.5px] hover:bg-black/5" style={{ paddingLeft: 12 + depth * 16 }}>
            {t.label.trim()}
          </button>
          {t.subitems?.length ? render(t.subitems, depth + 1) : null}
        </div>
      ));
    return render(toc);
  }, [toc]);

  return (
    <ReaderChrome
      title={meta?.title ?? "Reading"}
      subtitle={loc.chapter}
      onClose={onClose}
      bg={theme.bg}
      fg={theme.fg}
      chrome={theme.chrome}
      pinned={!!panel}
      aside={panel === "notes" ? (
        <HighlightOutline highlights={highlights} onJump={jumpToHighlight} onClose={() => setPanel(null)} fg={theme.fg} bg="transparent" />
      ) : null}
      tools={
        <>
          <ToolBtn label="Contents" onClick={() => setPanel(panel === "toc" ? null : "toc")} active={panel === "toc"}><List size={17} /></ToolBtn>
          <ToolBtn label="Search" onClick={() => setPanel(panel === "search" ? null : "search")} active={panel === "search"}><Search size={17} /></ToolBtn>
          <ToolBtn label="Highlights" onClick={() => setPanel(panel === "notes" ? null : "notes")} active={panel === "notes"}><Highlighter size={17} /></ToolBtn>
          <ToolBtn label="Bookmark this page" onClick={bookmarkHere}><BookmarkIcon size={17} /></ToolBtn>
          <ToolBtn label="Typography" onClick={() => setPanel(panel === "type" ? null : "type")} active={panel === "type"}><Type size={17} /></ToolBtn>
          <span className="mx-1 h-5 w-px bg-current opacity-20" />
          <ToolBtn label="Single page" onClick={() => setLayout("single")} active={prefs.layout === "single"}><RectangleVertical size={17} /></ToolBtn>
          <ToolBtn label="Two-page spread" onClick={() => setLayout("spread")} active={prefs.layout === "spread"}><BookOpen size={17} /></ToolBtn>
          <ToolBtn label="Continuous scroll" onClick={() => setLayout("scroll")} active={prefs.layout === "scroll"}><Rows3 size={17} /></ToolBtn>
        </>
      }
      bottomLeft={loc.total ? `Page ${loc.page} of ${loc.total}` : " "}
      bottomRight={`${Math.round(loc.pct * 100)}%`}
    >
      <div className="absolute inset-0 flex">
        {prefs.layout !== "scroll" && (
          <button onClick={prev} className="group z-10 flex w-14 shrink-0 items-center justify-center opacity-0 transition-opacity hover:opacity-60" aria-label="Previous page">
            <ChevronLeft size={28} />
          </button>
        )}
        <div ref={(el) => { if (el && !el.dataset.wz) { el.dataset.wz = "1"; el.addEventListener("wheel", epubWheelZoom, { passive: false }); } }} className="relative min-w-0 flex-1" style={{ padding: `${prefs.layout === "scroll" ? 6 : 16}px ${pad}px 8px` }}>
          <div ref={host} className={`h-full w-full ${prefs.layout === "scroll" ? "mx-auto max-w-[760px]" : ""}`} />
          {twoUp && !loading && (
            <div className="pointer-events-none absolute bottom-6 left-1/2 top-16 w-px -translate-x-1/2"
              style={{ background: `linear-gradient(180deg, transparent, ${theme.muted}33, transparent)` }} />
          )}
        </div>
        {prefs.layout !== "scroll" && (
          <button onClick={next} className="group z-10 flex w-14 shrink-0 items-center justify-center opacity-0 transition-opacity hover:opacity-60" aria-label="Next page">
            <ChevronRight size={28} />
          </button>
        )}
      </div>

      {loading && <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="animate-spin opacity-50" /></div>}
      {error && <div className="absolute inset-0 flex items-center justify-center p-10 text-center text-sm opacity-70">Couldn’t open this EPUB: {error}</div>}

      {popover && (
        <HighlightPopover
          key={popover.id ?? "new"}
          target={popover}
          onPick={(color, note) => (popover.id != null ? editHighlight(popover.id, { color }) : addHighlight(color, note))}
          onNote={(note) => popover.id != null && editHighlight(popover.id, { note })}
          onDelete={popover.id != null ? () => removeHighlight(popover.id!) : undefined}
          onClose={() => { setPopover(null); setSelection(null); }}
        />
      )}
      {noteDots.map((d) => (
        <button key={d.id} onClick={() => {
          const h = highlights.find((x) => x.id === d.id);
          if (h) setPopover({ x: d.x, top: d.y, bottom: d.y + 16, text: h.text, id: h.id, color: h.color, note: h.note });
        }}
          title={d.note} aria-label="Show note"
          className="fixed z-40 grid h-4 w-4 -translate-y-1/2 place-items-center rounded-full shadow ring-1 ring-black/10 transition-transform hover:scale-125"
          style={{ left: d.x, top: d.y, background: hlColor(d.color) }}>
          <StickyNote size={9} className="text-black/70" />
        </button>
      ))}
      {footnote && (
        <div className="fixed z-50 max-h-64 w-[380px] overflow-y-auto rounded-xl p-4 text-[14px] leading-relaxed shadow-2xl"
          style={{ left: Math.min(footnote.x, window.innerWidth - 400), top: Math.min(footnote.y + 8, window.innerHeight - 280), background: theme.chrome, color: theme.fg, border: `1px solid ${theme.muted}44`, backdropFilter: "blur(16px)" }}>
          <button onClick={() => setFootnote(null)} className="float-right opacity-60 hover:opacity-100" aria-label="Close note"><X size={14} /></button>
          <div className="font-serif" dangerouslySetInnerHTML={{ __html: footnote.html }} />
        </div>
      )}

      <Panel open={panel === "toc"} onClose={() => setPanel(null)} bg={theme.bg} fg={theme.fg}>
        <div className="border-b border-black/10 px-5 py-4 text-sm font-semibold">Contents</div>
        <div className="flex-1 overflow-y-auto p-2">{tocTree}</div>
      </Panel>
      <Panel open={panel === "type"} side="right" onClose={() => setPanel(null)} bg={theme.bg} fg={theme.fg}>
        <div className="border-b border-black/10 px-5 py-4 text-sm font-semibold">Typography</div>
        <TypographyPanel />
      </Panel>
      <Panel open={panel === "search"} side="right" onClose={() => setPanel(null)} bg={theme.bg} fg={theme.fg}>
        <div className="border-b border-black/10 p-4">
          <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === "Enter" && runSearch()}
            placeholder="Search in book…" className="w-full rounded-lg border border-current/20 bg-transparent px-3 py-2 text-sm outline-none" />
        </div>
        <div className="flex-1 overflow-y-auto p-2">
          {searching && <div className="p-4 text-center"><Loader2 className="mx-auto animate-spin opacity-60" size={18} /></div>}
          {results?.length === 0 && !searching && <div className="p-4 text-sm opacity-60">No matches.</div>}
          {results?.map((r, i) => (
            <button key={i} onClick={() => { rendRef.current?.display(r.cfi); setPanel(null); }} className="block w-full rounded-lg px-3 py-2 text-left text-[13px] leading-snug hover:bg-black/5">
              …{r.excerpt.trim()}…
            </button>
          ))}
        </div>
      </Panel>
    </ReaderChrome>
  );
}

/** Viewport box of a range inside an epub.js iframe. */
function rangeBox(range: Range, doc: Document): { x: number; top: number; bottom: number; left: number; right: number } | null {
  const rects = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
  if (!rects.length) return null;
  const frame = [...document.querySelectorAll("iframe")].find((f) => f.contentDocument === doc)?.getBoundingClientRect();
  const ox = frame?.left ?? 0;
  const oy = frame?.top ?? 0;
  const top = Math.min(...rects.map((r) => r.top)) + oy;
  const bottom = Math.max(...rects.map((r) => r.bottom)) + oy;
  const first = rects[0];
  const last = rects[rects.length - 1];
  return { x: ox + (first.left + Math.max(...rects.map((r) => r.right))) / 2, top, bottom, left: first.left + ox, right: last.right + ox };
}

/** Ctrl/Cmd + wheel in reflowable books scales the text (there's no fixed page to zoom). */
let wheelAcc = 0;
function epubWheelZoom(e: WheelEvent) {
  if (!(e.ctrlKey || e.metaKey)) return;
  e.preventDefault();
  wheelAcc += e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
  if (Math.abs(wheelAcc) < 40) return;
  const st = useSettings.getState();
  const size = Math.min(40, Math.max(12, st.reader.fontSize + (wheelAcc < 0 ? 1 : -1)));
  wheelAcc = 0;
  if (size !== st.reader.fontSize) st.set("reader", { ...st.reader, fontSize: size });
}
