import { BarChart3, BookOpen, Headphones, LayoutDashboard, Search, Settings, Tags, Users, Library as SeriesIcon, RefreshCw, Building2 } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { fmtLabel } from "../../lib/format";
import { openBook, primaryAction } from "../../lib/open";
import { useLibrary } from "../../store/library";
import { useRouter, type Route } from "../../store/router";
import { useUI } from "../../store/ui";
import { useUpdater } from "../../store/updater";
import { Cover } from "../common/Cover";

interface Item {
  id: string;
  label: string;
  sub?: string;
  icon: ReactNode;
  run: () => void;
  section: string;
}

function score(hay: string, q: string): number {
  const h = hay.toLowerCase();
  if (h.startsWith(q)) return 3;
  if (h.includes(" " + q)) return 2;
  if (h.includes(q)) return 1;
  // subsequence fuzzy match
  let i = 0;
  for (const c of h) if (c === q[i]) i++;
  return i === q.length ? 0.5 : 0;
}

export function CommandPalette() {
  const open = useUI((s) => s.palette);
  const setOpen = useUI((s) => s.setPalette);
  const books = useLibrary((s) => s.books);
  const go = useRouter((s) => s.go);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen(!useUI.getState().palette);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setOpen]);

  useEffect(() => {
    if (open) {
      setQ("");
      setSel(0);
    }
  }, [open]);

  const items = useMemo<Item[]>(() => {
    const nav = (label: string, route: Route, icon: ReactNode): Item => ({
      id: "nav-" + label, label, icon, section: "Go to", run: () => go(route),
    });
    const commands: Item[] = [
      nav("Dashboard", { name: "dashboard" }, <LayoutDashboard size={16} />),
      nav("Audiobooks", { name: "library", kind: "audio" }, <Headphones size={16} />),
      nav("Books", { name: "library", kind: "book" }, <BookOpen size={16} />),
      nav("Authors", { name: "explore", kind: "authors" }, <Users size={16} />),
      nav("Genres", { name: "explore", kind: "genres" }, <Tags size={16} />),
      nav("Series", { name: "explore", kind: "series" }, <SeriesIcon size={16} />),
      nav("Publishers", { name: "explore", kind: "publishers" }, <Building2 size={16} />),
      nav("Statistics", { name: "stats" }, <BarChart3 size={16} />),
      nav("Settings", { name: "settings" }, <Settings size={16} />),
      { id: "cmd-rescan", label: "Rescan library", icon: <RefreshCw size={16} />, section: "Commands", run: () => api.rescan() },
      { id: "cmd-update", label: "Check for updates", icon: <RefreshCw size={16} />, section: "Commands", run: () => useUpdater.getState().check(true) },
    ];
    const query = q.trim().toLowerCase();
    if (!query) {
      const recent = [...books]
        .filter((b) => b.lastOpened)
        .sort((a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0))
        .slice(0, 6)
        .map((b) => bookItem(b, "Recent"));
      return [...recent, ...commands];
    }
    const scored = books
      .map((b) => ({
        b,
        s: Math.max(score(b.title, query) * 2, ...b.authors.map((a) => score(a, query)), b.series ? score(b.series, query) : 0),
      }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 30)
      .map((x) => bookItem(x.b, "Library"));
    const cmds = commands.filter((c) => score(c.label, query) > 0);
    return [...scored, ...cmds];

    function bookItem(b: (typeof books)[number], section: string): Item {
      return {
        id: "book-" + b.id + section,
        label: b.title,
        sub: `${b.authors.join(", ")} · ${b.formats.map(fmtLabel).join(" / ")}`,
        icon: <div className="w-7"><Cover book={b} rounded="rounded" /></div>,
        section,
        run: () => go({ name: "book", id: b.id }),
      };
    }
  }, [q, books, go]);

  useEffect(() => setSel(0), [q]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-idx="${sel}"]`)?.scrollIntoView({ block: "nearest" });
  }, [sel]);

  const run = (i: Item, alt = false) => {
    setOpen(false);
    if (alt && i.id.startsWith("book-")) {
      const b = books.find((x) => i.id.startsWith(`book-${x.id}`));
      if (b) return openBook(b, { prefer: primaryAction(b) === "listen" ? "audio" : "read" });
    }
    i.run();
  };

  let lastSection = "";
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[90] flex items-start justify-center bg-black/45 pt-[12vh] backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <motion.div
            className="glass-strong glass-lit w-[620px] max-w-[92vw] overflow-hidden rounded-2xl shadow-2xl"
            initial={{ opacity: 0, scale: 0.95, y: -10 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: -6 }}
            transition={{ type: "spring", stiffness: 420, damping: 32 }}
          >
            <div className="flex items-center gap-3 border-b border-line px-4 py-3.5">
              <Search size={18} className="text-ink-faint" />
              <input
                autoFocus
                value={q}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setSel((s) => Math.min(items.length - 1, s + 1)); }
                  else if (e.key === "ArrowUp") { e.preventDefault(); setSel((s) => Math.max(0, s - 1)); }
                  else if (e.key === "Enter" && items[sel]) run(items[sel], e.metaKey || e.ctrlKey);
                  else if (e.key === "Escape") setOpen(false);
                }}
                placeholder="Search titles, authors, series, or commands…"
                className="flex-1 bg-transparent text-[15px] outline-none placeholder:text-ink-faint"
              />
              <kbd className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] text-ink-faint">ESC</kbd>
            </div>
            <div ref={listRef} className="max-h-[52vh] overflow-y-auto p-2">
              {items.length === 0 && <div className="px-3 py-10 text-center text-sm text-ink-faint">No results for “{q}”</div>}
              {items.map((item, idx) => {
                const header = item.section !== lastSection ? item.section : null;
                lastSection = item.section;
                return (
                  <div key={item.id}>
                    {header && <div className="px-3 pb-1 pt-2 text-[10.5px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{header}</div>}
                    <button
                      data-idx={idx}
                      onMouseMove={() => setSel(idx)}
                      onClick={() => run(item)}
                      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left ${sel === idx ? "bg-white/[0.08]" : ""}`}
                    >
                      <span className="flex shrink-0 items-center justify-center text-ink-soft">{item.icon}</span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] text-ink">{item.label}</span>
                        {item.sub && <span className="block truncate text-[11.5px] text-ink-faint">{item.sub}</span>}
                      </span>
                      {sel === idx && <kbd className="text-[10px] text-ink-faint">↵</kbd>}
                    </button>
                  </div>
                );
              })}
            </div>
            <div className="flex gap-4 border-t border-line px-4 py-2 text-[11px] text-ink-faint">
              <span>↑↓ navigate</span><span>↵ open</span><span>Ctrl/⌘ + ↵ read now</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
