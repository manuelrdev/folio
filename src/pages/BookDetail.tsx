import {
  BookOpen, ChevronLeft, Eye, EyeOff, FolderOpen, FolderPlus, Headphones, PenLine, Pencil, FileText, Clock, Activity,
  Timer, Percent, Globe, Loader2,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Carousel } from "../components/common/Carousel";
import { Cover } from "../components/common/Cover";
import { Badge, Card, ProgressBar, StarRating } from "../components/common/ui";
import { CollectionPicker } from "../components/shell/Editors";
import { api } from "../lib/api";
import { dayKey, fmtBytes, fmtDate, fmtDuration, fmtLabel, isAudioFormat, pct, relTime } from "../lib/format";
import { openBook } from "../lib/open";
import { isTauri } from "../lib/platform";
import type { BookDetail as Detail, Highlight, Session, Status } from "../lib/types";
import { useLibrary } from "../store/library";
import { useRouter } from "../store/router";
import { useTheme } from "../store/theme";
import { useUI } from "../store/ui";
import { MetadataDrawer } from "./MetadataDrawer";
import { HighlightOutline } from "../readers/HighlightOutline";
import { useReader } from "../store/reader";

type Tab = "details" | "files" | "log" | "highlights";
const STATUS_LABEL: Record<Status, string> = { unread: "Unread", reading: "Reading", rereading: "Rereading", completed: "Completed" };

async function reveal(path: string) {
  if (!isTauri) return;
  const { revealItemInDir } = await import("@tauri-apps/plugin-opener");
  await revealItemInDir(path);
}

export function BookDetail({ id, initialTab }: { id: number; initialTab?: Tab }) {
  const [book, setBook] = useState<Detail | null>(null);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [highlights, setHighlights] = useState<Highlight[]>([]);
  const [tab, setTab] = useState<Tab>(initialTab ?? "details");
  const [pickCollections, setPickCollections] = useState(false);
  const [editMeta, setEditMeta] = useState(false);
  const back = useRouter((s) => s.back);
  const stack = useRouter((s) => s.stack);
  const books = useLibrary((s) => s.books);
  const summary = useLibrary((s) => s.byId.get(id));
  const refreshBooks = useLibrary((s) => s.refreshBooks);
  const patchBook = useLibrary((s) => s.patchBook);
  const toast = useUI((s) => s.showToast);
  const [fetching, setFetching] = useState(false);

  const load = useCallback(async () => {
    const [b, s, h] = await Promise.all([api.getBook(id), api.getSessions(id), api.listHighlights(id)]);
    setBook(b);
    setSessions(s);
    setHighlights(h);
  }, [id]);

  useEffect(() => {
    load();
  }, [load, summary?.progress, summary?.cover320]);

  // adaptive book-colour theming while this page is open
  useEffect(() => {
    if (book?.palette) useTheme.getState().setBookPalette(book.palette, "detail");
    return () => useTheme.getState().clear("detail");
  }, [book?.palette]);

  const update = async (patch: Record<string, unknown>) => {
    if (!book) return;
    await api.updateBook(book.id, patch);
    setBook({ ...book, ...(patch as Partial<Detail>) });
    patchBook(book.id, patch as never);
    if ("status" in patch) {
      await refreshBooks();
      load();
    }
  };

  const fetchInfo = async () => {
    if (!book || fetching) return;
    setFetching(true);
    try {
      const m = await api.fetchBookInfo(book.id);
      if (m) {
        await refreshBooks();
        await load();
        toast(`Updated from ${m.sources.join(" + ") || "online catalogues"}`);
      } else toast("No match found online. Try editing the title or ISBN first.");
    } catch (e) {
      toast(`Couldn’t fetch book info: ${String(e).slice(0, 120)}`);
    } finally {
      setFetching(false);
    }
  };

  /** Open the reader at a highlight (with a pulse on it). */
  const openHighlight = async (h: Highlight) => {
    if (!book) return;
    const file = book.files.find((f) => f.id === h.fileId) ?? book.files.find((f) => !isAudioFormat(f.format));
    if (!file) return;
    api.touchBook(book.id).catch(() => {});
    useReader.getState().show({
      bookId: book.id, fileId: file.id, format: file.format, path: file.path,
      location: file.location, progress: file.progress, focusHighlight: { id: h.id, location: h.location },
    });
  };

  const similar = useMemo(() => {
    if (!book) return [];
    const scoreOf = (b: (typeof books)[number]) =>
      (book.series && b.series === book.series ? 5 : 0) +
      b.authors.filter((a) => book.authors.includes(a)).length * 3 +
      b.genres.filter((g) => book.genres.includes(g)).length;
    return books
      .filter((b) => b.id !== book.id)
      .map((b) => ({ b, s: scoreOf(b) }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s)
      .slice(0, 24)
      .map((x) => x.b);
  }, [book, books]);

  if (!book) {
    return (
      <div className="grid grid-cols-[300px_1fr_320px] gap-8 px-10 pt-20">
        <div className="skeleton aspect-[2/3] rounded-2xl" />
        <div className="space-y-4"><div className="skeleton h-10 w-2/3 rounded-lg" /><div className="skeleton h-40 rounded-2xl" /></div>
        <div className="skeleton h-80 rounded-2xl" />
      </div>
    );
  }

  const audioFiles = book.files.filter((f) => isAudioFormat(f.format));
  const readFiles = book.files.filter((f) => !isAudioFormat(f.format));
  const backLabel = book.categories.includes("comic") ? "Comics" : book.categories.length === 1 && book.categories[0] === "audio" ? "Audiobooks" : "Books";
  const totalSize = book.files.reduce((a, f) => a + f.size, 0);
  const glow = book.palette?.vibrant ?? "#10d9a8";

  return (
    <div className="pb-16">
      {/* top bar */}
      <div className="sticky top-0 z-10 flex items-center gap-6 border-b border-line/50 bg-[rgba(9,13,18,0.55)] px-10 py-3 backdrop-blur-xl">
        <button onClick={back} className="flex items-center gap-1 text-sm text-ink-soft hover:text-ink">
          <ChevronLeft size={16} /> {stack.length ? backLabel : "Dashboard"}
        </button>
        <div className="flex gap-1">
          {([["details", "Details"], ["files", "Files"], ["log", "Reading Log"], ["highlights", "Highlights"]] as [Tab, string][]).map(([k, label]) => (
            <button key={k} onClick={() => setTab(k)} className={`relative rounded-lg px-3 py-1.5 text-[13px] ${tab === k ? "text-ink" : "text-ink-soft hover:text-ink"}`}>
              {tab === k && <motion.span layoutId="detail-tab" className="absolute inset-0 rounded-lg bg-white/[0.08]" />}
              <span className="relative">{label}{k === "highlights" && highlights.length ? ` · ${highlights.length}` : ""}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="mx-auto grid max-w-[1560px] grid-cols-[minmax(200px,260px)_minmax(0,1fr)] gap-x-8 gap-y-6 px-10 pt-8 xl:grid-cols-[clamp(220px,18vw,280px)_minmax(0,1fr)_clamp(280px,22vw,340px)] 2xl:gap-x-10">
        {/* LEFT */}
        <div className="space-y-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
            className="overflow-hidden rounded-2xl"
            style={{ boxShadow: `0 30px 80px -20px ${glow}88, 0 0 0 1px rgba(255,255,255,0.06)`, viewTransitionName: "cover-hero" } as React.CSSProperties}
          >
            <Cover book={book} size="lg" rounded="rounded-2xl" />
          </motion.div>
          <div className="flex gap-2">
            {readFiles.length > 0 && (
              <button onClick={() => openBook(book, { prefer: "read" })} className="btn-accent flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold">
                <BookOpen size={17} /> {book.progress > 0 && book.progress < 1 && !audioFiles.length ? "Continue" : "Read"}
              </button>
            )}
            {audioFiles.length > 0 && (
              <button onClick={() => openBook(book, { prefer: "audio" })}
                className={`${readFiles.length ? "btn-ghost" : "btn-accent"} flex flex-1 items-center justify-center gap-2 rounded-xl py-3 text-sm font-semibold`}>
                <Headphones size={17} /> Listen
              </button>
            )}
          </div>
          <div className="grid grid-cols-5 gap-2">
            <IconBtn label={book.status === "completed" ? "Mark as unread" : "Mark as read"} onClick={() => update({ status: book.status === "completed" ? "unread" : "completed" })}>
              {book.status === "completed" ? <EyeOff size={17} /> : <Eye size={17} />}
            </IconBtn>
            <IconBtn label="Open file location" onClick={() => book.files[0] && reveal(book.files[0].path)}><FolderOpen size={17} /></IconBtn>
            <IconBtn label="Add to collection" onClick={() => setPickCollections(true)}><FolderPlus size={17} /></IconBtn>
            <IconBtn label="Edit metadata" onClick={() => setEditMeta(true)}><Pencil size={17} /></IconBtn>
            <IconBtn label="Fetch Book Info (Open Library / Google Books)" onClick={fetchInfo}>
              {fetching ? <Loader2 size={17} className="animate-spin" /> : <Globe size={17} />}
            </IconBtn>
          </div>
        </div>

        {/* CENTER */}
        <div className="min-w-0 space-y-5">
          {tab === "details" && (
            <>
              <div>
                {book.series && (
                  <button onClick={() => useRouter.getState().go({ name: "filter", kind: "series", value: book.series! })}
                    className="mb-1 text-[12px] font-semibold uppercase tracking-[0.14em] text-accent hover:underline">
                    {book.series}{book.seriesIndex != null ? ` · #${book.seriesIndex}` : ""}
                  </button>
                )}
                <h1 className="max-w-[46ch] text-balance break-words font-serif font-semibold tracking-tight" style={{ fontSize: "clamp(1.35rem, 2.2vw, 2.1rem)", lineHeight: 1.2 }}>{book.title}</h1>
                <div className="mt-2 flex flex-wrap gap-x-2 text-[15px] text-ink-soft">
                  {book.authors.length ? book.authors.map((a, i) => (
                    <button key={a} onClick={() => useRouter.getState().go({ name: "filter", kind: "author", value: a })} className="hover:text-ink hover:underline">
                      {a}{i < book.authors.length - 1 ? "," : ""}
                    </button>
                  )) : <span>Unknown author</span>}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <StarRating value={book.rating} onChange={(v) => update({ rating: v })} />
                <select
                  value={book.status}
                  onChange={(e) => update({ status: e.target.value })}
                  className="glass rounded-lg px-3 py-1.5 text-[13px] outline-none"
                >
                  {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s} className="bg-elevated">{STATUS_LABEL[s]}</option>)}
                </select>
                <div className="flex items-center gap-1.5">
                  {book.formats.map((f) => <Badge key={f} accent>{fmtLabel(f)}</Badge>)}
                </div>
              </div>

              <div className="flex items-center gap-3">
                <ProgressBar value={book.progress} height="h-2" className="max-w-md" />
                <span className="text-sm tabular-nums text-ink-soft">{pct(book.progress)}</span>
              </div>

              <SynopsisCard book={book} onSave={(review) => update({ review })} />
              <AnalyticsCard book={book} sessions={sessions} />
            </>
          )}
          {tab === "files" && <FilesTab book={book} />}
          {tab === "log" && <LogTab sessions={sessions} />}
          {tab === "highlights" && (
            highlights.length ? (
              <Card className="p-4">
                <HighlightOutline highlights={highlights} onJump={openHighlight} variant="page" />
              </Card>
            ) : <Card className="p-10 text-center text-sm text-ink-faint">No highlights yet. Select text while reading a PDF or EPUB to highlight it and add notes.</Card>
          )}
        </div>

        {/* RIGHT */}
        <div className="col-span-2 space-y-5 xl:col-span-1">
          <Card className="p-5" lit>
            <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Details</h3>
            <dl className="space-y-2.5 text-[13px]">
              <Row k="Publisher" v={book.publisher} />
              <Row k="Published" v={book.published} />
              <Row k="Language" v={book.language?.toUpperCase()} />
              {book.duration ? <Row k="Duration" v={fmtDuration(book.duration)} /> : <Row k="Pages" v={book.pageCount ? String(book.pageCount) : null} />}
              <Row k="ISBN" v={book.isbn} mono />
              <Row k="File Size" v={fmtBytes(totalSize)} />
              <Row k="Library" v={book.categories.map((c) => ({ audio: "Audiobooks", book: "Books", comic: "Comics & Manga" }[c])).join(", ")} />
              <Row k="Genres" v={book.genres.join(", ") || null} />
              <Row k="Date Added" v={fmtDate(book.dateAdded)} />
              <DateRow k="Start Date" value={book.startDate} onChange={(v) => update({ startDate: v })} />
              <DateRow k="Finish Date" value={book.finishDate} onChange={(v) => update({ finishDate: v })} />
            </dl>
          </Card>
          <Card className="p-5">
            <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Formats</h3>
            <div className="space-y-3">
              {book.files.map((f) => (
                <button key={f.id} onClick={() => openBook(book, { fileId: f.id })} className="block w-full rounded-xl border border-line bg-white/[0.02] p-3 text-left hover:border-line-strong">
                  <div className="flex items-center justify-between">
                    <Badge accent>{fmtLabel(f.format)}</Badge>
                    <span className="text-xs text-ink-faint">{fmtBytes(f.size)} · {f.fileCount} file{f.fileCount === 1 ? "" : "s"}</span>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <ProgressBar value={f.progress} />
                    <span className="text-[11px] tabular-nums text-ink-faint">{pct(f.progress)}</span>
                  </div>
                </button>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {similar.length > 0 && (
        <div className="mt-12 px-10">
          <Carousel title="Similar Books" books={similar} />
        </div>
      )}

      <CollectionPicker open={pickCollections} onClose={() => setPickCollections(false)} bookId={book.id} memberOf={book.collections} onChange={load} />
      <MetadataDrawer
        open={editMeta}
        book={book}
        onClose={() => setEditMeta(false)}
        onSaved={async () => {
          await refreshBooks();
          await load();
          toast("Metadata saved");
        }}
      />
    </div>
  );
}

function IconBtn({ children, label, onClick }: { children: ReactNode; label: string; onClick: () => void }) {
  return (
    <button onClick={onClick} title={label} aria-label={label} className="btn-ghost flex items-center justify-center rounded-xl py-2.5 text-ink-soft hover:text-ink">
      {children}
    </button>
  );
}

function Row({ k, v, mono }: { k: string; v: string | null | undefined; mono?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <dt className="shrink-0 text-ink-faint">{k}</dt>
      <dd className={`truncate text-right text-ink ${mono ? "font-mono text-[12px]" : ""}`} title={v ?? ""}>{v || "—"}</dd>
    </div>
  );
}

function DateRow({ k, value, onChange }: { k: string; value: number | null; onChange: (v: number | null) => void }) {
  const v = value ? dayKey(new Date(value)) : "";
  const [editing, setEditing] = useState(false);
  // An empty <input type="date"> renders today's date as a placeholder in WebKit,
  // which looked like a real start/finish date. Show an em dash until one is set.
  if (!value && !editing) {
    return (
      <div className="flex items-center justify-between gap-4">
        <dt className="text-ink-faint">{k}</dt>
        <button onClick={() => setEditing(true)} className="rounded-md px-1 text-ink-faint hover:bg-white/5 hover:text-ink" title={`Set ${k.toLowerCase()}`}>—</button>
      </div>
    );
  }
  return (
    <div className="flex items-center justify-between gap-4">
      <dt className="text-ink-faint">{k}</dt>
      <input
        autoFocus={editing && !value}
        onBlur={() => setEditing(false)}
        type="date"
        value={v}
        onChange={(e) => onChange(e.target.value ? new Date(e.target.value + "T12:00:00").getTime() : null)}
        className="rounded-md bg-transparent text-right text-ink outline-none [color-scheme:dark] hover:bg-white/5"
      />
    </div>
  );
}

function SynopsisCard({ book, onSave }: { book: Detail; onSave: (r: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(book.review ?? "");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setDraft(book.review ?? ""), [book.review]);
  const long = (book.description?.length ?? 0) > 420;
  return (
    <Card className="p-6" lit>
      <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Synopsis</h3>
      <p className={`font-serif text-[15.5px] leading-relaxed text-ink/90 ${!expanded && long ? "line-clamp-5" : ""}`}>
        {book.description || "No synopsis yet. Use the metadata editor to add one or fetch it online."}
      </p>
      {long && <button onClick={() => setExpanded(!expanded)} className="mt-1 text-xs text-accent">{expanded ? "Show less" : "Read more"}</button>}

      <div className="mt-5 border-t border-line pt-4">
        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Personal Review</h3>
          {!editing && (
            <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 text-xs text-accent hover:underline">
              <PenLine size={13} /> {book.review ? "Edit review" : "Write Review"}
            </button>
          )}
        </div>
        {editing ? (
          <div>
            <textarea
              autoFocus
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={5}
              placeholder="What did you think?"
              className="w-full resize-y rounded-xl border border-line bg-black/25 p-3 font-serif text-[15px] leading-relaxed outline-none focus:border-[color-mix(in_srgb,var(--theme-accent)_50%,transparent)]"
            />
            <div className="mt-2 flex justify-end gap-2">
              <button onClick={() => { setEditing(false); setDraft(book.review ?? ""); }} className="btn-ghost rounded-lg px-3 py-1.5 text-xs">Cancel</button>
              <button onClick={() => { onSave(draft.trim() || null); setEditing(false); }} className="btn-accent rounded-lg px-3 py-1.5 text-xs font-semibold">Save review</button>
            </div>
          </div>
        ) : book.review ? (
          <p className="whitespace-pre-wrap font-serif text-[15px] italic leading-relaxed text-ink-soft">{book.review}</p>
        ) : (
          <p className="text-sm text-ink-faint">You haven’t reviewed this yet.</p>
        )}
      </div>
    </Card>
  );
}

function AnalyticsCard({ book, sessions }: { book: Detail; sessions: Session[] }) {
  const total = sessions.reduce((a, s) => a + s.seconds, 0);
  const avg = sessions.length ? total / sessions.length : 0;
  const days = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of sessions) {
      const k = dayKey(new Date(s.started));
      map.set(k, (map.get(k) ?? 0) + s.seconds);
    }
    return Array.from({ length: 30 }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (29 - i));
      return map.get(dayKey(d)) ?? 0;
    });
  }, [sessions]);
  const max = Math.max(1, ...days);
  const W = 300, H = 48;
  const pts = days.map((v, i) => `${(i / 29) * W},${H - (v / max) * (H - 4) - 2}`).join(" ");
  return (
    <Card className="p-6">
      <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Your Reading Analytics</h3>
      <div className="grid grid-cols-4 gap-3">
        <Stat icon={<Activity size={14} />} label="Total Sessions" value={String(sessions.length)} />
        <Stat icon={<Clock size={14} />} label="Total Time" value={fmtDuration(total, true)} />
        <Stat icon={<Timer size={14} />} label="Avg Session" value={fmtDuration(avg, true)} />
        <Stat icon={<Percent size={14} />} label="Progress" value={pct(book.progress)} />
      </div>
      <div className="mt-5">
        <div className="mb-1 text-[11px] text-ink-faint">Last 30 days</div>
        <svg viewBox={`0 0 ${W} ${H}`} className="h-12 w-full" preserveAspectRatio="none">
          <defs>
            <linearGradient id="spark" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="var(--theme-accent)" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--theme-accent)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon points={`0,${H} ${pts} ${W},${H}`} fill="url(#spark)" />
          <motion.polyline points={pts} fill="none" stroke="var(--theme-accent)" strokeWidth="1.8" vectorEffect="non-scaling-stroke"
            initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: [0.22, 1, 0.36, 1] }} />
        </svg>
      </div>
      {sessions.length > 0 && (
        <div className="mt-4 space-y-2.5">
          <div className="text-[11px] text-ink-faint">Recent sessions</div>
          {sessions.slice(0, 5).map((s, i) => (
            <div key={s.id} className="flex items-center gap-3 text-[12px]">
              <span className="w-24 shrink-0 text-ink-faint">{relTime(s.started)}</span>
              <div className="relative h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
                <motion.div
                  className="absolute h-full rounded-full bg-accent"
                  initial={{ width: 0 }}
                  animate={{ left: `${s.startProgress * 100}%`, width: `${Math.max(0.8, (s.endProgress - s.startProgress) * 100)}%` }}
                  transition={{ duration: 0.8, delay: i * 0.06 }}
                />
              </div>
              <span className="w-14 shrink-0 text-right tabular-nums text-ink-soft">{fmtDuration(s.seconds, true)}</span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="rounded-xl border border-line bg-white/[0.02] p-3">
      <div className="flex items-center gap-1.5 text-[11px] text-ink-faint"><span className="text-accent">{icon}</span>{label}</div>
      <div className="mt-1 text-lg font-semibold tabular-nums">{value}</div>
    </div>
  );
}

function FilesTab({ book }: { book: Detail }) {
  return (
    <Card className="divide-y divide-line">
      {book.files.map((f) => (
        <div key={f.id} className="flex items-center gap-4 p-4">
          <FileText size={18} className="shrink-0 text-ink-faint" />
          <div className="min-w-0 flex-1">
            <div className="truncate text-sm" title={f.path}>{f.path}</div>
            <div className="mt-0.5 text-xs text-ink-faint">
              {fmtLabel(f.format)} · {fmtBytes(f.size)} · {f.fileCount} file{f.fileCount === 1 ? "" : "s"} · {pct(f.progress)} read
              {f.chapters?.length ? ` · ${f.chapters.length} chapters` : ""}
            </div>
          </div>
          <button onClick={() => reveal(f.path)} className="btn-ghost flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs"><FolderOpen size={13} />Show</button>
          <button onClick={() => openBook(book, { fileId: f.id })} className="btn-accent rounded-lg px-3 py-1.5 text-xs font-semibold">Open</button>
        </div>
      ))}
    </Card>
  );
}

function LogTab({ sessions }: { sessions: Session[] }) {
  if (!sessions.length) return <Card className="p-10 text-center text-sm text-ink-faint">No reading sessions recorded yet.</Card>;
  return (
    <Card className="overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-white/[0.03] text-left text-[11px] uppercase tracking-wider text-ink-faint">
          <tr><th className="px-4 py-2.5">When</th><th className="px-4">Duration</th><th className="px-4">Progress</th><th className="px-4">Gained</th></tr>
        </thead>
        <tbody>
          {sessions.map((s) => (
            <tr key={s.id} className="border-t border-line">
              <td className="px-4 py-2.5">{new Date(s.started).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</td>
              <td className="px-4 tabular-nums">{fmtDuration(s.seconds)}</td>
              <td className="px-4 tabular-nums">{pct(s.startProgress)} → {pct(s.endProgress)}</td>
              <td className="px-4 tabular-nums text-accent">+{pct(Math.max(0, s.endProgress - s.startProgress))}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}

