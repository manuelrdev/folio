import {
  Bookmark, ChevronDown, ListMusic, Loader2, Maximize2, Moon, Pause, Play, RotateCcw, RotateCw, SkipBack, SkipForward, X,
} from "lucide-react";
import { titlebarProps } from "../../lib/windowDrag";
import { isMac } from "../../lib/platform";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../lib/api";
import { fmtClock } from "../../lib/format";
import type { Bookmark as BM } from "../../lib/types";
import { useDismiss } from "../../hooks/useDismiss";
import { usePlayer } from "../../store/player";
import { useTheme } from "../../store/theme";
import { useUI } from "../../store/ui";
import { Cover } from "../common/Cover";

const RATES = [0.5, 0.75, 0.9, 1, 1.1, 1.2, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4];

function Scrubber({ value, max, onSeek, chapters }: { value: number; max: number; onSeek: (v: number) => void; chapters?: { start: number }[] }) {
  const [drag, setDrag] = useState<number | null>(null);
  const v = drag ?? value;
  return (
    <div className="group relative h-4 w-full cursor-pointer"
      onPointerDown={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const calc = (x: number) => Math.max(0, Math.min(1, (x - r.left) / r.width)) * max;
        setDrag(calc(e.clientX));
        const move = (ev: PointerEvent) => setDrag(calc(ev.clientX));
        const up = (ev: PointerEvent) => {
          onSeek(calc(ev.clientX));
          setDrag(null);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
        };
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}>
      <div className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-full bg-white/15">
        <div className="h-full bg-accent" style={{ width: `${max ? (v / max) * 100 : 0}%` }} />
      </div>
      {chapters?.map((c, i) => i > 0 && (
        <div key={i} className="absolute top-1/2 h-2 w-px -translate-y-1/2 bg-white/30" style={{ left: `${(c.start / max) * 100}%` }} />
      ))}
      <div className="absolute top-1/2 h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 shadow transition-opacity group-hover:opacity-100"
        style={{ left: `${max ? (v / max) * 100 : 0}%` }} />
    </div>
  );
}

function SleepMenu({ onClose }: { onClose: () => void }) {
  const setSleep = usePlayer((s) => s.setSleep);
  const sleep = usePlayer((s) => s.sleep);
  const opts: [string, number | "chapter" | null][] = [["Off", null], ["5 min", 5], ["15 min", 15], ["30 min", 30], ["45 min", 45], ["1 hour", 60], ["End of chapter", "chapter"]];
  const ref = useRef<HTMLDivElement>(null);
  useDismiss(ref, onClose, "[data-sleep-toggle]");
  return (
    <motion.div
      ref={ref}
      initial={{ opacity: 0, y: 6, scale: 0.98 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
      className="glass-strong absolute bottom-12 right-0 z-10 w-44 origin-bottom-right rounded-xl p-1.5 shadow-2xl"
    >
      {opts.map(([label, v]) => (
        <button key={label} onClick={() => { setSleep(v); onClose(); }}
          className={`block w-full rounded-lg px-3 py-1.5 text-left text-[13px] hover:bg-white/10 ${(v === null && !sleep) || (v === "chapter" && sleep?.kind === "chapter") ? "text-accent" : ""}`}>
          {label}
        </button>
      ))}
    </motion.div>
  );
}

export function AudioPlayer() {
  const p = usePlayer();
  const [showSleep, setShowSleep] = useState(false);
  const [showChapters, setShowChapters] = useState(false);
  const [bookmarks, setBookmarks] = useState<BM[]>([]);
  const toast = useUI((s) => s.showToast);
  const closeSleep = useCallback(() => setShowSleep(false), []);
  // the mini and full-screen players share this menu state: never carry it across
  useEffect(() => setShowSleep(false), [p.expanded]);
  const chIdx = p.chapterIndex();
  const chapter = p.chapters[chIdx];
  const chEnd = p.chapters[chIdx + 1]?.start ?? p.total;

  useEffect(() => {
    if (p.expanded && p.book?.palette) useTheme.getState().setBookPalette(p.book.palette, "player");
    else useTheme.getState().clear("player");
  }, [p.expanded, p.book?.palette]);

  useEffect(() => {
    if (p.book) api.listBookmarks(p.book.id).then(setBookmarks).catch(() => {});
  }, [p.book]);

  // global media shortcuts while not typing (registered once, not on every position tick)
  const hasBook = !!p.book;
  useEffect(() => {
    if (!hasBook) return;
    const k = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || document.querySelector("[data-reader-open]")) return;
      if (e.code === "Space" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); usePlayer.getState().toggle(); }
      if (e.key === "MediaPlayPause") usePlayer.getState().toggle();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [hasBook]);

  if (!p.book) return null;

  const addBookmark = async () => {
    if (!p.book) return;
    const label = `${chapter?.title ?? "Bookmark"} · ${fmtClock(p.position - (chapter?.start ?? 0))}`;
    await api.addBookmark(p.book.id, p.fileId, JSON.stringify({ t: p.position }), label);
    setBookmarks(await api.listBookmarks(p.book.id));
    toast("Bookmark added");
  };
  const sleepLabel = p.sleep?.kind === "time" ? `${Math.max(1, Math.round((p.sleep.endsAt - Date.now()) / 60000))}m` : p.sleep?.kind === "chapter" ? "ch" : null;

  const controls = (big: boolean) => (
    <div className={`flex items-center ${big ? "gap-6" : "gap-2"}`}>
      <button onClick={() => p.gotoChapter(Math.max(0, chIdx - (p.position - (chapter?.start ?? 0) < 3 ? 1 : 0)))} className="rounded-full p-2 text-ink-soft hover:text-ink" aria-label="Previous chapter">
        <SkipBack size={big ? 22 : 16} />
      </button>
      <button onClick={() => p.skip(-15)} className="relative rounded-full p-2 text-ink-soft hover:text-ink" aria-label="Back 15 seconds">
        <RotateCcw size={big ? 26 : 18} /><span className="absolute inset-0 flex items-center justify-center pt-0.5 text-[8px] font-bold">15</span>
      </button>
      <button onClick={p.toggle} className={`btn-accent flex items-center justify-center rounded-full ${big ? "h-16 w-16" : "h-10 w-10"}`} aria-label={p.playing ? "Pause" : "Play"}>
        {p.buffering && p.playing ? <Loader2 className="animate-spin" size={big ? 26 : 18} /> : p.playing ? <Pause size={big ? 28 : 18} fill="currentColor" /> : <Play size={big ? 28 : 18} fill="currentColor" className="ml-0.5" />}
      </button>
      <button onClick={() => p.skip(30)} className="relative rounded-full p-2 text-ink-soft hover:text-ink" aria-label="Forward 30 seconds">
        <RotateCw size={big ? 26 : 18} /><span className="absolute inset-0 flex items-center justify-center pt-0.5 text-[8px] font-bold">30</span>
      </button>
      <button onClick={() => p.gotoChapter(chIdx + 1)} className="rounded-full p-2 text-ink-soft hover:text-ink" aria-label="Next chapter">
        <SkipForward size={big ? 22 : 16} />
      </button>
    </div>
  );

  /** `full`: rendered in the full-screen player (the mini player stays mounted underneath it) */
  const extras = (full: boolean) => (
    <div className="relative flex items-center gap-1">
      <select value={p.rate} onChange={(e) => p.setRate(parseFloat(e.target.value))}
        className="rounded-lg bg-white/[0.06] px-2 py-1 text-xs tabular-nums outline-none hover:bg-white/10" aria-label="Playback speed">
        {RATES.map((r) => <option key={r} value={r} className="bg-elevated">{r}×</option>)}
      </select>
      <button data-sleep-toggle onClick={() => setShowSleep(!showSleep)} className={`flex items-center gap-1 rounded-lg p-2 hover:bg-white/10 ${p.sleep ? "text-accent" : "text-ink-soft"}`} aria-label="Sleep timer">
        <Moon size={16} />{sleepLabel && <span className="text-[10px]">{sleepLabel}</span>}
      </button>
      <button onClick={addBookmark} className="rounded-lg p-2 text-ink-soft hover:bg-white/10 hover:text-ink" aria-label="Add bookmark"><Bookmark size={16} /></button>
      {showSleep && full === p.expanded && <SleepMenu onClose={closeSleep} />}
    </div>
  );

  return (
    <>
      {/* mini player */}
      <motion.div
        initial={{ y: 90 }}
        animate={{ y: 0 }}
        className="glass-strong relative z-30 flex h-[76px] shrink-0 items-center gap-5 border-t border-line px-5"
      >
        <button onClick={() => p.setExpanded(true)} className="group flex w-[280px] min-w-0 items-center gap-3 text-left">
          <div className="relative w-11 shrink-0 overflow-hidden rounded-md shadow-lg">
            <Cover book={p.book} rounded="rounded-md" />
            <div className="absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition-opacity group-hover:opacity-100"><Maximize2 size={14} /></div>
          </div>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold">{p.book.title}</div>
            <div className="truncate text-[11.5px] text-ink-faint">{chapter?.title ?? p.book.authors.join(", ")}</div>
          </div>
        </button>
        <div className="flex flex-1 flex-col items-center gap-0.5">
          {controls(false)}
          <div className="flex w-full max-w-[620px] items-center gap-3 text-[10.5px] tabular-nums text-ink-faint">
            <span className="w-14 text-right">{fmtClock(p.position)}</span>
            <Scrubber value={p.position} max={p.total} onSeek={p.seek} />
            <span className="w-14">-{fmtClock(p.total - p.position)}</span>
          </div>
        </div>
        <div className="flex w-[280px] items-center justify-end gap-1">
          {extras(false)}
          <button onClick={p.close} className="rounded-lg p-2 text-ink-faint hover:bg-white/10 hover:text-ink" aria-label="Close player"><X size={16} /></button>
        </div>
      </motion.div>

      {/* full-screen player */}
      <AnimatePresence>
        {p.expanded && (
          <motion.div
            className="fixed inset-0 z-[65] flex flex-col overflow-hidden bg-canvas"
            initial={{ opacity: 0, y: 40 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 40 }}
            transition={{ type: "spring", stiffness: 260, damping: 30 }}
          >
            {/* cover-matched dynamic background */}
            <div className="pointer-events-none absolute inset-0">
              {/* wide, multi-stop gradients are already soft: no blur filter needed */}
              <div className="absolute inset-0 opacity-60" style={{ background: `radial-gradient(75% 65% at 30% 30%, var(--theme-glow-1), color-mix(in srgb, var(--theme-glow-1) 35%, transparent) 40%, transparent 75%), radial-gradient(65% 65% at 75% 70%, var(--theme-glow-2), color-mix(in srgb, var(--theme-glow-2) 35%, transparent) 40%, transparent 75%)` }} />
              <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-[#090d12]" />
            </div>
            <div {...titlebarProps} className={`relative flex h-14 items-center justify-between px-6 ${isMac ? "pl-[84px]" : ""}`}>
              <button onClick={() => p.setExpanded(false)} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-ink-soft hover:text-ink">
                <ChevronDown size={18} /> Minimise
              </button>
              <button onClick={() => setShowChapters(!showChapters)} className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm ${showChapters ? "bg-white/10" : "text-ink-soft hover:text-ink"}`}>
                <ListMusic size={16} /> Chapters
              </button>
            </div>
            <div className="relative flex min-h-0 flex-1">
              <div className="flex flex-1 flex-col items-center justify-center gap-8 px-10 pb-10">
                <motion.div layoutId="player-cover" className="w-[min(36vh,340px)] overflow-hidden rounded-2xl"
                  style={{ boxShadow: `0 40px 100px -20px ${p.book.palette?.vibrant ?? "#10d9a8"}99` }}>
                  <Cover book={p.book} size="lg" rounded="rounded-2xl" />
                </motion.div>
                <div className="text-center">
                  <div className="font-serif text-3xl font-semibold">{p.book.title}</div>
                  <div className="mt-1 text-ink-soft">{p.book.authors.join(", ")}</div>
                  {chapter && <div className="mt-3 text-sm text-accent">{chapter.title}</div>}
                </div>
                <div className="w-full max-w-2xl">
                  <Scrubber value={p.position - (chapter?.start ?? 0)} max={chEnd - (chapter?.start ?? 0)} onSeek={(v) => p.seek((chapter?.start ?? 0) + v)} />
                  <div className="mt-1 flex justify-between text-xs tabular-nums text-ink-faint">
                    <span>{fmtClock(p.position - (chapter?.start ?? 0))}</span>
                    <span>{Math.round((p.position / Math.max(1, p.total)) * 100)}% · {fmtClock(p.total - p.position)} left in book</span>
                    <span>-{fmtClock(chEnd - p.position)}</span>
                  </div>
                </div>
                {controls(true)}
                {extras(true)}
              </div>
              <AnimatePresence>
                {showChapters && (
                  <motion.div initial={{ x: 360 }} animate={{ x: 0 }} exit={{ x: 360 }} transition={{ type: "spring", stiffness: 320, damping: 34 }}
                    className="glass-strong w-[360px] shrink-0 overflow-y-auto border-l border-line p-3">
                    <div className="px-2 pb-2 text-xs font-semibold uppercase tracking-wider text-ink-faint">Chapters</div>
                    {p.chapters.map((c, i) => (
                      <button key={i} onClick={() => p.gotoChapter(i)}
                        className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[13px] ${i === chIdx ? "bg-white/10 text-accent" : "hover:bg-white/5"}`}>
                        <span className="w-6 text-right text-[11px] tabular-nums text-ink-faint">{i + 1}</span>
                        <span className="flex-1 truncate">{c.title}</span>
                        <span className="text-[11px] tabular-nums text-ink-faint">{fmtClock(c.start)}</span>
                      </button>
                    ))}
                    {bookmarks.length > 0 && (
                      <>
                        <div className="px-2 pb-2 pt-4 text-xs font-semibold uppercase tracking-wider text-ink-faint">Bookmarks</div>
                        {bookmarks.map((b) => (
                          <div key={b.id} className="group flex items-center gap-2 rounded-lg px-3 py-2 text-[13px] hover:bg-white/5">
                            <Bookmark size={13} className="text-accent" />
                            <button className="flex-1 truncate text-left" onClick={() => { try { p.seek(JSON.parse(b.location).t); } catch { /* ignore */ } }}>{b.label}</button>
                            <button onClick={async () => { await api.deleteBookmark(b.id); setBookmarks(bookmarks.filter((x) => x.id !== b.id)); }}
                              className="opacity-0 group-hover:opacity-100" aria-label="Delete bookmark"><X size={13} /></button>
                          </div>
                        ))}
                      </>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
