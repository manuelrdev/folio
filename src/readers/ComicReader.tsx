import { ArrowLeftRight, BookOpen, Columns2, Expand, Loader2, MoveHorizontal, MoveVertical, Rows3, ZoomIn, ZoomOut } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useReadingSession } from "../hooks/useReadingSession";
import { api } from "../lib/api";
import { pageSrc } from "../lib/platform";
import { useLibrary } from "../store/library";
import type { OpenReader } from "../store/reader";
import { useSettings, type ComicFit, type ComicMode } from "../store/settings";
import { ReaderChrome, ToolBtn } from "./ReaderChrome";

const MODES: { id: ComicMode; label: string; icon: React.ReactNode }[] = [
  { id: "rtl", label: "Manga (right-to-left)", icon: <ArrowLeftRight size={17} /> },
  { id: "ltr", label: "Comic (left-to-right)", icon: <BookOpen size={17} /> },
  { id: "double", label: "Double-page spread", icon: <Columns2 size={17} /> },
  { id: "webtoon", label: "Webtoon (vertical strip)", icon: <Rows3 size={17} /> },
];

export function ComicReader({ open, onClose }: { open: OpenReader; onClose: () => void }) {
  const meta = useLibrary((s) => s.byId.get(open.bookId));
  const patchBook = useLibrary((s) => s.patchBook);
  const savedMode = useSettings((s) => s.comicMode);
  const fit = useSettings((s) => s.comicFit);
  const coverOffset = useSettings((s) => s.comicCoverOffset);
  const set = useSettings((s) => s.set);
  const [mode, setMode] = useState<ComicMode>(savedMode ?? (meta?.mangaRtl ? "rtl" : "ltr"));
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(() => (open.location ? parseInt(open.location) || 0 : 0));
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [error, setError] = useState<string | null>(null);
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const strip = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const zoomRef = useRef({ zoom: 1, pan: { x: 0, y: 0 } });
  zoomRef.current = { zoom, pan };
  const [zoomFlash, setZoomFlash] = useState(0);

  // Ctrl/Cmd + wheel (and trackpad pinch) zoom, keeping the point under the cursor fixed
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      const { zoom: z0, pan: p0 } = zoomRef.current;
      const dy = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * 400 : e.deltaY;
      const z1 = Math.min(4, Math.max(1, z0 * Math.exp(-dy * 0.0025)));
      const box = el.getBoundingClientRect();
      const mx = e.clientX - (box.left + box.width / 2);
      const my = e.clientY - (box.top + box.height / 2);
      const k = z1 / z0;
      const pan = z1 <= 1.001 ? { x: 0, y: 0 } : { x: mx - k * (mx - p0.x), y: my - k * (my - p0.y) };
      zoomRef.current = { zoom: z1, pan };
      setZoom(z1);
      setPan(pan);
      setZoomFlash(Date.now());
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, [count, mode]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "0") {
        e.preventDefault();
        setZoom(1);
        setPan({ x: 0, y: 0 });
      }
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, []);
  const [showPill, setShowPill] = useState(false);
  useEffect(() => {
    if (!zoomFlash) return;
    setShowPill(true);
    const t = setTimeout(() => setShowPill(false), 1800);
    return () => clearTimeout(t);
  }, [zoomFlash]);
  const progressRef = useRef(open.progress);

  useReadingSession(open.bookId, open.fileId, () => progressRef.current);

  useEffect(() => {
    api.comicInfo(open.fileId).then((i) => setCount(i.count)).catch((e) => setError(String(e)));
  }, [open.fileId]);

  // pages shown together in double mode: [0] alone if cover offset, then pairs
  const spreads = useMemo(() => {
    if (mode !== "double") return Array.from({ length: count }, (_, i) => [i]);
    const out: number[][] = [];
    let i = 0;
    if (coverOffset && count > 0) out.push([i++]);
    while (i < count) {
      out.push(i + 1 < count ? [i, i + 1] : [i]);
      i += 2;
    }
    return out;
  }, [mode, count, coverOffset]);
  const spreadIdx = Math.max(0, spreads.findIndex((s) => s.includes(page)));

  const persist = useCallback((p: number) => {
    if (!count) return;
    const prog = count <= 1 ? 1 : p / (count - 1);
    progressRef.current = prog;
    api.saveProgress(open.fileId, prog, String(p)).catch(() => {});
    patchBook(open.bookId, { progress: prog, lastOpened: Date.now() });
  }, [count, open.fileId, open.bookId, patchBook]);

  useEffect(() => {
    if (mode === "webtoon") return;
    const t = setTimeout(() => persist(page), 500);
    // decode the next pages early (the Rust side has already pre-fetched them)
    for (let k = 1; k <= 3; k++) if (page + k < count) new Image().src = pageSrc(open.fileId, page + k);
    return () => clearTimeout(t);
  }, [page, mode, persist, count, open.fileId]);

  const go = useCallback((delta: number) => {
    const target = spreads[Math.min(spreads.length - 1, Math.max(0, spreadIdx + delta))];
    if (target) setPage(target[0]);
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [spreads, spreadIdx]);
  // in RTL, "left" means forward
  const left = () => go(mode === "rtl" ? 1 : -1);
  const right = () => go(mode === "rtl" ? -1 : 1);

  const changeMode = (m: ComicMode) => {
    setMode(m);
    set("comicMode", m);
  };
  const cycleFit = () => set("comicFit", (fit === "height" ? "width" : fit === "width" ? "original" : "height") as ComicFit);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (mode === "webtoon") return;
      else if (e.key === "ArrowLeft" || e.key === "a") left();
      else if (e.key === "ArrowRight" || e.key === "d") right();
      else if (e.key === " " || e.key === "PageDown") go(1);
      else if (e.key === "PageUp") go(-1);
      else if (e.key === "Home") setPage(0);
      else if (e.key === "End") setPage(count - 1);
      else if (e.key === "+" || e.key === "=") setZoom((z) => Math.min(5, z * 1.25));
      else if (e.key === "-") setZoom((z) => Math.max(1, z / 1.25));
      else if (e.key === "0") { setZoom(1); setPan({ x: 0, y: 0 }); }
      else if (e.key === "f") cycleFit();
      else if (e.key === "m") changeMode(MODES[(MODES.findIndex((x) => x.id === mode) + 1) % MODES.length].id);
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  });

  // webtoon progress from scroll position
  useEffect(() => {
    if (mode !== "webtoon" || !strip.current || !count) return;
    const el = strip.current;
    const target = el.querySelector(`[data-page="${page}"]`);
    target?.scrollIntoView();
    let t: ReturnType<typeof setTimeout> | null = null;
    const onScroll = () => {
      const imgs = [...el.querySelectorAll<HTMLElement>("[data-page]")];
      const mid = el.scrollTop + el.clientHeight / 2;
      const cur = imgs.find((im) => im.offsetTop + im.offsetHeight > mid);
      const p = cur ? parseInt(cur.dataset.page!) : 0;
      setPage(p);
      if (t) clearTimeout(t);
      t = setTimeout(() => persist(p), 600);
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, count]);

  const imgStyle = (n: number): React.CSSProperties => {
    const half = n === 2;
    if (fit === "height") return { maxHeight: "100%", maxWidth: half ? "50%" : "100%", height: "100%", objectFit: "contain" };
    if (fit === "width") return { width: half ? "50%" : "100%", height: "auto" };
    return {};
  };

  const current = spreads[spreadIdx] ?? [];
  const ordered = mode === "rtl" || (mode === "double" && meta?.mangaRtl) ? [...current].reverse() : current;

  return (
    <ReaderChrome
      title={meta?.title ?? "Comic"}
      onClose={onClose}
      bg="#07090c"
      fg="#e6e9ee"
      chrome="rgba(10,13,18,0.85)"
      tools={
        <>
          {MODES.map((m) => (
            <ToolBtn key={m.id} label={m.label} onClick={() => changeMode(m.id)} active={mode === m.id}>{m.icon}</ToolBtn>
          ))}
          <span className="mx-1 h-5 w-px bg-white/15" />
          {mode === "double" && (
            <ToolBtn label={coverOffset ? "Cover offset: on" : "Cover offset: off"} onClick={() => set("comicCoverOffset", !coverOffset)} active={coverOffset}>
              <span className="text-[11px] font-bold">1|2</span>
            </ToolBtn>
          )}
          <ToolBtn label="Fit height" onClick={() => set("comicFit", "height")} active={fit === "height"}><MoveVertical size={17} /></ToolBtn>
          <ToolBtn label="Fit width" onClick={() => set("comicFit", "width")} active={fit === "width"}><MoveHorizontal size={17} /></ToolBtn>
          <ToolBtn label="Original size" onClick={() => set("comicFit", "original")} active={fit === "original"}><Expand size={17} /></ToolBtn>
          {mode !== "webtoon" && (
            <>
              <ToolBtn label="Zoom out" onClick={() => setZoom((z) => Math.max(1, z / 1.25))}><ZoomOut size={17} /></ToolBtn>
              <ToolBtn label="Zoom in" onClick={() => setZoom((z) => Math.min(5, z * 1.25))}><ZoomIn size={17} /></ToolBtn>
            </>
          )}
        </>
      }
      bottomLeft={count ? `Page ${page + 1}${current.length === 2 ? `–${current[1] + 1}` : ""} of ${count}` : " "}
      bottomCenter={
        count > 1 && mode !== "webtoon" ? (
          <input
            type="range"
            min={0}
            max={count - 1}
            value={page}
            dir={mode === "rtl" ? "rtl" : "ltr"}
            onChange={(e) => setPage(parseInt(e.target.value))}
            className="w-[40vw] accent-[var(--theme-accent)]"
          />
        ) : null
      }
      bottomRight={count ? `${Math.round((page / Math.max(1, count - 1)) * 100)}%` : ""}
    >
      {error && <div className="absolute inset-0 flex items-center justify-center p-10 text-sm opacity-70">Couldn’t open this archive: {error}</div>}
      {!count && !error && <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="animate-spin opacity-60" /></div>}

      {count > 0 && mode === "webtoon" && (
        <div ref={strip} className="absolute inset-0 overflow-y-auto">
          <div className={`mx-auto flex flex-col items-center ${fit === "width" ? "w-full" : "w-[min(100%,860px)]"}`}>
            {Array.from({ length: count }, (_, i) => (
              <img key={i} data-page={i} src={pageSrc(open.fileId, i)} loading="lazy" decoding="async" alt={`Page ${i + 1}`}
                className="block w-full select-none" style={{ minHeight: 200 }} draggable={false} />
            ))}
          </div>
        </div>
      )}

      {count > 0 && mode !== "webtoon" && (
        <div
          ref={stage}
          className={`absolute inset-0 flex items-center justify-center py-1.5 ${fit === "height" ? "overflow-hidden" : "overflow-auto"} ${zoom > 1 ? "cursor-grab active:cursor-grabbing" : ""}`}
          onPointerDown={(e) => {
            if (zoom > 1) drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
          }}
          onPointerMove={(e) => {
            if (drag.current) setPan({ x: drag.current.px + e.clientX - drag.current.x, y: drag.current.py + e.clientY - drag.current.y });
          }}
          onPointerUp={() => (drag.current = null)}
          onPointerLeave={() => (drag.current = null)}
          onClick={(e) => {
            if (zoom > 1) return;
            const x = e.clientX / window.innerWidth;
            if (x < 0.33) left();
            else if (x > 0.67) right();
          }}
        >
          <div
            className={`flex h-full w-full justify-center ${fit === "height" ? "items-center" : "items-start"}`}
            style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`, transition: drag.current || showPill ? "none" : "transform 160ms ease-out", willChange: zoom > 1 ? "transform" : undefined }}
          >
            {ordered.map((n) => (
              <img key={n} src={pageSrc(open.fileId, n)} alt={`Page ${n + 1}`} draggable={false} decoding="async"
                className="select-none shadow-2xl" style={imgStyle(ordered.length)} />
            ))}
          </div>
        </div>
      )}
      {showPill && zoom > 1.01 && mode !== "webtoon" && (
        <div className="absolute bottom-12 left-1/2 z-20 flex -translate-x-1/2 items-center gap-2 rounded-full bg-black/70 px-3.5 py-1.5 text-xs text-white shadow-lg backdrop-blur">
          <span className="tabular-nums">{Math.round(zoom * 100)}%</span>
          <span className="opacity-40">·</span>
          <button onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }} className="font-medium text-[var(--theme-accent)] hover:underline">Reset</button>
        </div>
      )}
    </ReaderChrome>
  );
}
