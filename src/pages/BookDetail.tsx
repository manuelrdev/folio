import {
  BookOpen, ChevronLeft, Eye, EyeOff, FolderOpen, FolderPlus, Headphones, PenLine, Pencil, FileText, Clock, Activity,
  Timer, Percent, Globe, Loader2, ChevronRight, Search, StickyNote,
} from "lucide-react";
import { motion } from "motion/react";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Cover } from "../components/common/Cover";
import { Badge, Card, ProgressBar, StarRating } from "../components/common/ui";
import { CollectionPicker } from "../components/shell/Editors";
import { api } from "../lib/api";
import { dayKey, fmtBytes, fmtDate, fmtDuration, fmtLabel, isAudioFormat, pct, relTime } from "../lib/format";
import { openBook } from "../lib/open";
import { isTauri, modKey } from "../lib/platform";
import type { Book, BookDetail as Detail, Highlight, Session, Status } from "../lib/types";
import { hlColor, hlPlace } from "../lib/highlights";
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
  const [metaTab, setMetaTab] = useState<"edit" | "search">("edit");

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
      const { book: fresh, report } = await api.fetchBookInfo(book.id);
      // show the new details right away, then refresh the library grid in the background
      setBook(fresh);
      patchBook(fresh.id, fresh as never);
      refreshBooks();
      const from = report.sources.join(" + ");
      const fields = report.updated.join(", ");
      if (report.found && fields) toast(`Updated from ${from}: ${fields}`);
      else if (report.found) toast(`Already up to date with ${from}`);
      else if (fields) toast(`No online match, but filled from the file: ${fields}. Use Edit → Search Online Manually for more.`);
      else {
        toast("No online match found. Opening Search Online Manually…");
        setMetaTab("search");
        setEditMeta(true);
      }
    } catch (e) {
      toast(`Couldn’t fetch book info: ${String(e).slice(0, 160)}`);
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
    <div className="pb-6">
      {/* compact top bar */}
      <div className="sticky top-0 z-10 border-b border-line/50 chrome-bar">
        <div className="mx-auto flex h-11 w-full max-w-[1680px] items-center gap-4 px-5">
          <button onClick={back} className="flex items-center gap-1 text-[13px] text-ink-soft hover:text-ink">
            <ChevronLeft size={16} /> {stack.length ? backLabel : "Dashboard"}
          </button>
          <div className="flex gap-0.5">
            {([["details", "Details"], ["files", "Files"], ["log", "Reading Log"], ["highlights", "Highlights"]] as [Tab, string][]).map(([k, label]) => (
              <button key={k} role="tab" onClick={() => setTab(k)} className={`relative rounded-full px-3 py-1 text-[12.5px] ${tab === k ? "text-ink" : "text-ink-soft hover:text-ink"}`}>
                {tab === k && <motion.span layoutId="detail-tab" className="absolute inset-0 rounded-full bg-white/[0.09]" />}
                <span className="relative">{label}{k === "highlights" && highlights.length ? ` · ${highlights.length}` : ""}</span>
              </button>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={() => useUI.getState().setPalette(true)} className="flex items-center gap-2 rounded-lg border border-line bg-white/[0.03] px-2.5 py-1 text-[12px] text-ink-faint hover:border-line-strong hover:text-ink-soft">
              <Search size={13} /> Search <kbd className="rounded bg-white/10 px-1 font-sans text-[10px]">{modKey} K</kbd>
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto w-full max-w-[1680px] px-5 py-4">
        <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[240px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)]">
          {/* LEFT RAIL */}
          <div className="mx-auto flex w-full max-w-[260px] flex-col gap-3 lg:mx-0">
            <motion.div
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="overflow-hidden rounded-xl"
              style={{ boxShadow: `0 24px 60px -18px ${glow}99, 0 8px 18px -8px rgba(0,0,0,0.6), 0 0 0 1px rgba(255,255,255,0.07)` }}
            >
              <Cover book={book} size="lg" rounded="rounded-xl" />
            </motion.div>
            {readFiles.length > 0 && (
              <button onClick={() => openBook(book, { prefer: "read" })} className="btn-accent flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold">
                <BookOpen size={16} /> {book.progress > 0 && book.progress < 1 ? "Continue" : "Read"}
              </button>
            )}
            {audioFiles.length > 0 && (
              <button onClick={() => openBook(book, { prefer: "audio" })}
                className={`${readFiles.length ? "btn-ghost" : "btn-accent"} flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold`}>
                <Headphones size={16} /> Listen
              </button>
            )}
            <div className="grid grid-cols-5 gap-1.5">
              <IconBtn label={book.status === "completed" ? "Mark as unread" : "Mark as read"} onClick={() => update({ status: book.status === "completed" ? "unread" : "completed" })}>
                {book.status === "completed" ? <EyeOff size={16} /> : <Eye size={16} />}
              </IconBtn>
              <IconBtn label="Open file location" onClick={() => book.files[0] && reveal(book.files[0].path)}><FolderOpen size={16} /></IconBtn>
              <IconBtn label="Add to collection" onClick={() => setPickCollections(true)}><FolderPlus size={16} /></IconBtn>
              <IconBtn label="Edit metadata" onClick={() => { setMetaTab("edit"); setEditMeta(true); }}><Pencil size={16} /></IconBtn>
              <IconBtn label="Fetch Book Info (Open Library / Google Books)" onClick={fetchInfo}>
                {fetching ? <Loader2 size={16} className="animate-spin" /> : <Globe size={16} />}
              </IconBtn>
            </div>
            <FormatsCard book={book} onOpen={(fid) => openBook(book, { fileId: fid })} />
          </div>

          {/* RIGHT CONTENT */}
          <div className="min-w-0">
            <div className="mb-3">
              {book.series && (
                <button onClick={() => useRouter.getState().go({ name: "filter", kind: "series", value: book.series! })}
                  className="mb-0.5 text-[11px] font-semibold uppercase tracking-[0.14em] text-accent hover:underline">
                  {book.series}{book.seriesIndex != null ? ` · #${book.seriesIndex}` : ""}
                </button>
              )}
              <h1 className="line-clamp-2 break-words font-semibold leading-tight tracking-tight" style={{ fontSize: "clamp(1.25rem, 1.9vw, 1.75rem)" }} title={book.title}>
                {book.title}
              </h1>
              <div className="mt-0.5 flex flex-wrap gap-x-1.5 text-sm text-white/70">
                {book.authors.length ? book.authors.map((a, i) => (
                  <button key={a} onClick={() => useRouter.getState().go({ name: "filter", kind: "author", value: a })} className="hover:text-ink hover:underline">
                    {a}{i < book.authors.length - 1 ? "," : ""}
                  </button>
                )) : <span>Unknown author</span>}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <StarRating value={book.rating} onChange={(v) => update({ rating: v })} />
                  <span className="text-[12px] tabular-nums text-ink-faint">{book.rating ? book.rating.toFixed(1) : "—"}</span>
                </div>
                <select value={book.status} onChange={(e) => update({ status: e.target.value })}
                  className="glass rounded-lg px-2.5 py-1 text-[12.5px] outline-none">
                  {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s} className="bg-elevated">{STATUS_LABEL[s]}</option>)}
                </select>
                <div className="flex items-center gap-1">{book.formats.map((f) => <Badge key={f} accent>{fmtLabel(f)}</Badge>)}</div>
                <div className="flex items-center gap-2 text-[12px] tabular-nums text-ink-soft">
                  <ProgressBar value={book.progress} className="w-48" />
                  <span className="whitespace-nowrap">{progressLabel(book)}</span>
                </div>
              </div>
            </div>

            {tab === "details" && (
              <div className="grid grid-cols-1 gap-4 xl:grid-cols-[1.15fr_0.85fr]">
                <SynopsisCard book={book} onSave={(review) => update({ review })} />
                <DetailsCard book={book} totalSize={totalSize} onDate={(k, v) => update({ [k]: v })} />
                <AnalyticsCard book={book} sessions={sessions} />
                <HighlightsPreview highlights={highlights} onOpen={openHighlight} onViewAll={() => setTab("highlights")} />
              </div>
            )}
            {tab === "files" && <FilesTab book={book} />}
            {tab === "log" && <LogTab sessions={sessions} />}
            {tab === "highlights" && (
              highlights.length ? (
                <Card className="p-4">
                  <HighlightOutline highlights={highlights} onJump={openHighlight} variant="page" />
                </Card>
              ) : <Card className="p-8 text-center text-sm text-ink-faint">No highlights yet. Select text while reading a PDF or EPUB to highlight it and add notes.</Card>
            )}
          </div>
        </div>

        {similar.length > 0 && <SimilarStrip books={similar} />}
      </div>

      <CollectionPicker open={pickCollections} onClose={() => setPickCollections(false)} bookId={book.id} memberOf={book.collections} onChange={load} />
      <MetadataDrawer
        open={editMeta}
        initialTab={metaTab}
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
    <button onClick={onClick} title={label} aria-label={label} className="btn-ghost flex items-center justify-center rounded-lg py-2 text-ink-soft hover:text-ink">
      {children}
    </button>
  );
}

const nf = new Intl.NumberFormat();

function progressLabel(book: Detail): string {
  const p = `${Math.round(book.progress * 100)}% completed`;
  if (book.duration) return `${p} · ${fmtDuration(book.duration * book.progress, true)} of ${fmtDuration(book.duration, true)}`;
  if (book.pageCount) return `${p} · ${nf.format(Math.round(book.progress * book.pageCount))} of ${nf.format(book.pageCount)} pages`;
  return p;
}

function CardTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-2.5 flex items-center justify-between gap-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-soft">{children}</h3>
      {action}
    </div>
  );
}

function FormatsCard({ book, onOpen }: { book: Detail; onOpen: (fileId: number) => void }) {
  return (
    <Card className="rounded-xl p-3">
      <CardTitle>Formats</CardTitle>
      <div className="space-y-2">
        {book.files.map((f) => (
          <button key={f.id} onClick={() => onOpen(f.id)} className="block w-full rounded-lg border border-line bg-white/[0.02] p-2 text-left hover:border-line-strong">
            <div className="flex items-center justify-between gap-2">
              <Badge accent>{fmtLabel(f.format)}</Badge>
              <span className="truncate text-[11px] text-ink-faint">
                {fmtBytes(f.size)}
                {isAudioFormat(f.format) ? (book.duration ? ` · ${fmtDuration(book.duration, true)}` : "") : book.pageCount ? ` · ${nf.format(book.pageCount)} pages` : ""}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <ProgressBar value={f.progress} />
              <span className="shrink-0 text-[10.5px] tabular-nums text-ink-faint">{pct(f.progress)} read</span>
            </div>
          </button>
        ))}
      </div>
    </Card>
  );
}

function Row({ k, v, mono, onClick }: { k: string; v: string | null | undefined; mono?: boolean; onClick?: () => void }) {
  return (
    <div className="flex min-w-0 items-baseline justify-between gap-3">
      <dt className="shrink-0 text-ink-faint">{k}</dt>
      <dd className={`truncate text-right text-ink ${mono ? "font-mono text-[11.5px]" : ""}`} title={v ?? ""}>
        {v && onClick ? <button onClick={onClick} className="truncate underline-offset-2 hover:text-accent hover:underline">{v}</button> : v || "—"}
      </dd>
    </div>
  );
}

function DetailsCard({ book, totalSize, onDate }: { book: Detail; totalSize: number; onDate: (k: "startDate" | "finishDate", v: number | null) => void }) {
  const library = book.categories.map((c) => ({ audio: "Audiobooks", book: "Books", comic: "Comics" }[c])).join(", ");
  return (
    <Card className="rounded-xl p-4">
      <CardTitle>Details</CardTitle>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12.5px]">
        <Row k="Publisher" v={book.publisher} onClick={() => book.publisher && useRouter.getState().go({ name: "filter", kind: "publisher", value: book.publisher })} />
        <Row k="Language" v={book.language && book.language.length <= 3 ? book.language.toUpperCase() : book.language} />
        <Row k="Published" v={book.published} />
        <Row k="Size" v={fmtBytes(totalSize)} />
        {book.duration ? <Row k="Duration" v={fmtDuration(book.duration)} /> : <Row k="Pages" v={book.pageCount ? nf.format(book.pageCount) : null} />}
        <Row k="Library" v={library} />
        <Row k="ISBN" v={book.isbn} mono />
        <DateRow k="Started" value={book.startDate} onChange={(v) => onDate("startDate", v)} />
        {book.genres.length > 0 ? <Row k={book.genres.length > 1 ? "Genres" : "Genre"} v={book.genres.join(", ")} onClick={() => useRouter.getState().go({ name: "filter", kind: "genre", value: book.genres[0] })} /> : <Row k="Added" v={fmtDate(book.dateAdded)} />}
        {book.status === "completed" || book.finishDate ? <DateRow k="Finished" value={book.finishDate} onChange={(v) => onDate("finishDate", v)} /> : <div />}
      </dl>
    </Card>
  );
}

function HighlightsPreview({ highlights, onOpen, onViewAll }: { highlights: Highlight[]; onOpen: (h: Highlight) => void; onViewAll: () => void }) {
  const recent = [...highlights].sort((a, b) => (b.updated || b.created) - (a.updated || a.created)).slice(0, 3);
  return (
    <Card className="rounded-xl p-4">
      <CardTitle action={highlights.length ? <button onClick={onViewAll} className="text-[11.5px] text-accent hover:underline">View all</button> : undefined}>
        Highlights &amp; Notes{highlights.length ? ` (${highlights.length})` : ""}
      </CardTitle>
      {recent.length === 0 ? (
        <p className="text-[13px] text-ink-faint">Select text while reading to add highlights &amp; notes.</p>
      ) : (
        <div className="space-y-2">
          {recent.map((h) => {
            const c = hlColor(h.color);
            return (
              <button key={h.id} onClick={() => onOpen(h)}
                className="block w-full rounded-lg border-l-[3px] px-3 py-2 text-left transition-colors hover:brightness-125"
                style={{ borderColor: c, background: `color-mix(in srgb, ${c} 11%, rgba(255,255,255,0.02))` }}>
                <span className="line-clamp-2 font-serif text-[13.5px] leading-snug text-ink">“{h.text.trim()}”</span>
                {h.note && <span className="mt-1 line-clamp-1 flex items-center gap-1 text-[11.5px] text-ink-soft"><StickyNote size={11} className="shrink-0" />{h.note}</span>}
                <span className="mt-0.5 block text-[10.5px] text-ink-faint">{hlPlace(h)} · {relTime(h.updated || h.created)}</span>
              </button>
            );
          })}
        </div>
      )}
    </Card>
  );
}

function SimilarStrip({ books }: { books: Book[] }) {
  const ref = useRef<HTMLDivElement>(null);
  const scroll = (d: number) => ref.current?.scrollBy({ left: d * ref.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <div className="mt-4 border-t border-white/[0.08] pt-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-ink-soft">Similar Books</h3>
        <div className="flex gap-1">
          <button onClick={() => scroll(-1)} className="rounded-md p-1 text-ink-faint hover:bg-white/10 hover:text-ink" aria-label="Scroll left"><ChevronLeft size={15} /></button>
          <button onClick={() => scroll(1)} className="rounded-md p-1 text-ink-faint hover:bg-white/10 hover:text-ink" aria-label="Scroll right"><ChevronRight size={15} /></button>
        </div>
      </div>
      <div ref={ref} className="no-scrollbar flex gap-2 overflow-x-auto">
        {books.map((b) => (
          <button key={b.id} onClick={() => useRouter.getState().go({ name: "book", id: b.id })}
            className="flex w-[210px] shrink-0 items-center gap-2.5 rounded-lg border border-transparent p-1.5 text-left hover:border-line hover:bg-white/[0.04]">
            <div className="w-9 shrink-0 overflow-hidden rounded"><Cover book={b} rounded="rounded" /></div>
            <div className="min-w-0">
              <div className="line-clamp-2 text-[12.5px] font-medium leading-snug">{b.title}</div>
              <div className="truncate text-[11px] text-ink-faint">{b.authors[0] ?? "Unknown author"}</div>
            </div>
          </button>
        ))}
      </div>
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
      <div className="flex items-center justify-between gap-3">
        <dt className="text-ink-faint">{k}</dt>
        <button onClick={() => setEditing(true)} className="rounded-md px-1 text-ink-faint hover:bg-white/5 hover:text-ink" title={`Set ${k.toLowerCase()}`}>—</button>
      </div>
    );
  }
  return (
    <div className="flex min-w-0 items-center justify-between gap-3">
      <dt className="shrink-0 text-ink-faint">{k}</dt>
      <input
        autoFocus={editing && !value}
        onBlur={() => setEditing(false)}
        type="date"
        value={v}
        onChange={(e) => onChange(e.target.value ? new Date(e.target.value + "T12:00:00").getTime() : null)}
        className="min-w-0 rounded-md bg-transparent text-right text-[12px] text-ink outline-none [color-scheme:dark] hover:bg-white/5"
      />
    </div>
  );
}

function SynopsisCard({ book, onSave }: { book: Detail; onSave: (r: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(book.review ?? "");
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setDraft(book.review ?? ""), [book.review]);
  const long = (book.description?.length ?? 0) > 300;
  return (
    <Card className="rounded-xl p-4" lit>
      <CardTitle>Synopsis</CardTitle>
      <p className={`text-sm leading-relaxed text-ink/90 ${!expanded && long ? "line-clamp-4" : ""}`}>
        {book.description || "No synopsis yet. Use 🌐 Fetch Book Info or the metadata editor to add one."}
      </p>
      {long && <button onClick={() => setExpanded(!expanded)} className="mt-1 text-[11.5px] text-accent">{expanded ? "Show less" : "Show more"}</button>}

      <div className="my-3 border-t border-white/[0.08]" />
      <CardTitle action={!editing && (
        <button onClick={() => setEditing(true)} className="flex items-center gap-1 rounded-md p-1 text-[11.5px] text-accent hover:bg-white/5" aria-label={book.review ? "Edit review" : "Write review"} title={book.review ? "Edit review" : "Write review"}>
          <PenLine size={13} />
        </button>
      )}>Personal Review</CardTitle>
      {editing ? (
        <div>
          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} placeholder="What did you think?"
            className="w-full resize-y rounded-lg border border-line bg-black/25 p-2.5 text-sm leading-relaxed outline-none focus:border-[color-mix(in_srgb,var(--theme-accent)_50%,transparent)]" />
          <div className="mt-1.5 flex justify-end gap-2">
            <button onClick={() => { setEditing(false); setDraft(book.review ?? ""); }} className="btn-ghost rounded-lg px-3 py-1 text-xs">Cancel</button>
            <button onClick={() => { onSave(draft.trim() || null); setEditing(false); }} className="btn-accent rounded-lg px-3 py-1 text-xs font-semibold">Save</button>
          </div>
        </div>
      ) : book.review ? (
        <p className="line-clamp-4 whitespace-pre-wrap font-serif text-[14px] italic leading-relaxed text-ink-soft">{book.review}</p>
      ) : (
        <p className="text-[13px] text-ink-faint">You haven’t reviewed this yet.</p>
      )}
    </Card>
  );
}

function sessionWhen(ms: number): string {
  const d = new Date(ms);
  const today = dayKey(new Date());
  const y = new Date();
  y.setDate(y.getDate() - 1);
  const day = dayKey(d) === today ? "Today" : dayKey(d) === dayKey(y) ? "Yesterday" : d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${day}, ${d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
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
  const W = 300, H = 64;
  const pts = days.map((v, i) => `${(i / 29) * W},${H - (v / max) * (H - 6) - 3}`).join(" ");
  const gain = (s: Session) => {
    const d = Math.max(0, s.endProgress - s.startProgress);
    if (book.pageCount) return `+${Math.round(d * book.pageCount)} pages`;
    return `+${Math.round(d * 100)}%`;
  };
  return (
    <Card className="rounded-xl p-4">
      <CardTitle>Your Reading Analytics</CardTitle>
      <div className="grid grid-cols-4 gap-2">
        <Stat icon={<Activity size={12} />} label="Sessions" value={String(sessions.length)} />
        <Stat icon={<Clock size={12} />} label="Total" value={fmtDuration(total, true)} />
        <Stat icon={<Timer size={12} />} label="Avg" value={fmtDuration(avg, true)} />
        <Stat icon={<Percent size={12} />} label="Progress" value={pct(book.progress)} />
      </div>
      {sessions.length > 0 ? (
        <>
          <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 h-16 w-full" preserveAspectRatio="none" aria-label="Reading time, last 30 days">
            <defs>
              <linearGradient id="spark" x1="0" x2="0" y1="0" y2="1">
                <stop offset="0%" stopColor="var(--theme-accent)" stopOpacity="0.4" />
                <stop offset="100%" stopColor="var(--theme-accent)" stopOpacity="0" />
              </linearGradient>
            </defs>
            <polygon points={`0,${H} ${pts} ${W},${H}`} fill="url(#spark)" />
            <motion.polyline points={pts} fill="none" stroke="var(--theme-accent)" strokeWidth="1.8" vectorEffect="non-scaling-stroke"
              initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1, ease: [0.22, 1, 0.36, 1] }} />
          </svg>
          <div className="mt-2 space-y-1">
            {sessions.slice(0, 3).map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="truncate text-ink-soft">{sessionWhen(s.started)} <span className="text-ink-faint">— {fmtDuration(s.seconds, true)}</span></span>
                <span className="shrink-0 tabular-nums text-accent">{gain(s)}</span>
              </div>
            ))}
          </div>
        </>
      ) : (
        <p className="mt-3 text-[13px] text-ink-faint">Your sessions and a 30-day activity line appear here once you start reading.</p>
      )}
    </Card>
  );
}

function Stat({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-line bg-white/[0.02] px-2.5 py-2">
      <div className="flex items-center gap-1 truncate text-[10.5px] text-ink-faint"><span className="text-accent">{icon}</span>{label}</div>
      <div className="mt-0.5 truncate text-[15px] font-semibold tabular-nums">{value}</div>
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

