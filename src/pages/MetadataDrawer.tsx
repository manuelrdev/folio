import { Download, ImagePlus, Loader2, RotateCcw, Search } from "lucide-react";
import { useEffect, useState } from "react";
import { useGroupNames } from "../components/common/GroupDialog";
import { Drawer } from "../components/common/ui";
import { api } from "../lib/api";
import { isTauri } from "../lib/platform";
import type { BookDetail, OnlineMeta } from "../lib/types";

interface Fields {
  title: string;
  authors: string;
  series: string;
  seriesIndex: string;
  publisher: string;
  published: string;
  language: string;
  isbn: string;
  genres: string;
  description: string;
  pageCount: string;
}

const input = "w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none focus:border-[color-mix(in_srgb,var(--theme-accent)_60%,transparent)]";

/** Shorter title for catalogue searches (no edition / parentheses), mirrors the Rust helper. */
function searchTitle(t: string): string {
  return t
    .replace(/[’‘]/g, "'")
    .replace(/\s*[([][^)\]]*[)\]]/g, "")
    .replace(/[,:;\-–]?\s*\b(\d+(st|nd|rd|th)|first|second|third|revised|international|global|updated)\s+(edition|ed\.?)\b.*$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

type Tab = "edit" | "search";

export function MetadataDrawer({ open, book, onClose, onSaved, initialTab }: {
  open: boolean; book: BookDetail; onClose: () => void; onSaved: () => void; initialTab?: Tab;
}) {
  const [f, setF] = useState<Fields>(() => toFields(book));
  const genreNames = useGroupNames("genre");
  const seriesNames = useGroupNames("series");
  const publisherNames = useGroupNames("publisher");
  const [tab, setTab] = useState<Tab>("edit");
  const [q, setQ] = useState({ title: "", author: "", isbn: "" });
  const [results, setResults] = useState<OnlineMeta[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [applying, setApplying] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setF(toFields(book));
      setResults(null);
      setError(null);
      setQ({ title: searchTitle(book.title), author: book.authors[0] ?? "", isbn: book.isbn ?? "" });
    }
  }, [open, book]);

  useEffect(() => {
    if (open) setTab(initialTab ?? "edit");
  }, [open, initialTab]);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  // all catalogue requests run in Rust (no browser CORS/CSP), see meta/online.rs
  const search = async () => {
    setSearching(true);
    setError(null);
    setResults(null);
    try {
      const r = await api.searchOnline(q.title.trim(), q.author.trim() || null, q.isbn.trim() || null);
      setResults(r);
      if (!r.length) setError("No matches. Try a shorter title, only the author's surname, or the ISBN.");
    } catch (e) {
      setError(String(e));
    } finally {
      setSearching(false);
    }
  };

  const apply = async (r: OnlineMeta, i: number) => {
    setApplying(i);
    setError(null);
    try {
      const updated = await api.applyOnline(book.id, r);
      setF(toFields(updated));
      onSaved();
      setTab("edit");
    } catch (e) {
      setError(`Couldn’t apply: ${String(e)}`);
    } finally {
      setApplying(null);
    }
  };

  const pickCover = async () => {
    if (!isTauri) return;
    const { open: pick } = await import("@tauri-apps/plugin-dialog");
    const path = await pick({ multiple: false, filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }] });
    if (typeof path === "string") {
      await api.setCover(book.id, { path });
      onSaved();
    }
  };

  const save = async () => {
    setSaving(true);
    try {
      // only what changed: an untouched genre / series / publisher stays automatic
      const before = toFields(book);
      const changed = (k: keyof Fields) => f[k].trim() !== before[k].trim();
      const all: Record<string, [keyof Fields, unknown]> = {
        title: ["title", f.title.trim() || book.title],
        authors: ["authors", f.authors.trim()],
        series: ["series", f.series.trim() || null],
        seriesIndex: ["seriesIndex", f.seriesIndex ? parseFloat(f.seriesIndex) : null],
        publisher: ["publisher", f.publisher.trim() || null],
        published: ["published", f.published.trim() || null],
        language: ["language", f.language.trim() || null],
        isbn: ["isbn", f.isbn.trim() || null],
        genres: ["genres", f.genres.trim()],
        description: ["description", f.description.trim() || null],
        pageCount: ["pageCount", f.pageCount ? parseInt(f.pageCount) : null],
      };
      const patch = Object.fromEntries(Object.entries(all).filter(([, [k]]) => changed(k)).map(([key, [, v]]) => [key, v]));
      if (Object.keys(patch).length) await api.updateBook(book.id, patch);
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title="Edit Metadata">
      <div className="mb-4 flex gap-1 rounded-xl bg-white/[0.04] p-1">
        {([["edit", "Edit"], ["search", "Search Online Manually"]] as [Tab, string][]).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)}
            className={`flex-1 rounded-lg py-1.5 text-[13px] ${tab === k ? "bg-white/10 text-ink" : "text-ink-soft hover:text-ink"}`}>{label}</button>
        ))}
      </div>

      {tab === "search" && (
        <div className="space-y-3">
          <Field label="Title"><input className={input} value={q.title} onChange={(e) => setQ({ ...q, title: e.target.value })} onKeyDown={(e) => e.key === "Enter" && search()} /></Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Author"><input className={input} value={q.author} onChange={(e) => setQ({ ...q, author: e.target.value })} onKeyDown={(e) => e.key === "Enter" && search()} /></Field>
            <Field label="ISBN (searches by ISBN only)"><input className={input} value={q.isbn} onChange={(e) => setQ({ ...q, isbn: e.target.value })} onKeyDown={(e) => e.key === "Enter" && search()} /></Field>
          </div>
          <button onClick={search} disabled={searching || (!q.title.trim() && !q.isbn.trim())}
            className="btn-accent flex w-full items-center justify-center gap-2 rounded-lg py-2 text-sm font-semibold disabled:opacity-50">
            {searching ? <Loader2 size={15} className="animate-spin" /> : <Search size={15} />} Search Open Library &amp; Google Books
          </button>
          {error && <div className="whitespace-pre-wrap text-xs text-rose-300">{error}</div>}
          {results && results.length > 0 && (
            <div className="space-y-2">
              {results.map((r, i) => (
                <div key={i} className="flex gap-3 rounded-xl border border-line bg-white/[0.02] p-2.5">
                  {r.coverUrl
                    ? <img src={r.coverUrl} alt="" referrerPolicy="no-referrer" className="h-[78px] w-[52px] shrink-0 rounded object-cover" onError={(e) => ((e.target as HTMLImageElement).style.visibility = "hidden")} />
                    : <div className="h-[78px] w-[52px] shrink-0 rounded bg-white/5" />}
                  <div className="min-w-0 flex-1 text-[12px]">
                    <div className="line-clamp-2 text-[13px] font-medium leading-snug text-ink">{r.title ?? "Untitled"}</div>
                    <div className="truncate text-ink-soft">{r.authors.join(", ") || "Unknown author"}</div>
                    <div className="mt-0.5 truncate text-ink-faint">
                      {[r.publisher, r.published, r.language, r.pageCount ? `${r.pageCount} pages` : null, r.isbn].filter(Boolean).join(" · ") || "—"}
                    </div>
                    <div className="mt-1 flex items-center justify-between">
                      <span className="text-[10.5px] text-ink-faint">{r.sources.join(", ")}</span>
                      <button onClick={() => apply(r, i)} disabled={applying != null}
                        className="btn-accent flex items-center gap-1 rounded-md px-2.5 py-1 text-[11.5px] font-semibold disabled:opacity-50">
                        {applying === i ? <Loader2 size={12} className="animate-spin" /> : <Download size={12} />} Apply
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "edit" && (
      <div className="space-y-3">
        <div className="flex gap-2">
          <button onClick={pickCover} className="btn-ghost flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm"><ImagePlus size={15} /> Custom cover</button>
        </div>
        <Field label="Title"><input className={input} value={f.title} onChange={set("title")} /></Field>
        <Field label="Authors (separate with ;)"><input className={input} value={f.authors} onChange={set("authors")} /></Field>
        <div className="grid grid-cols-[1fr_90px] gap-2">
          <Field label="Series / collection"><input className={input} list="md-series" value={f.series} onChange={set("series")} /></Field>
          <Field label="#"><input className={input} value={f.seriesIndex} onChange={set("seriesIndex")} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Publisher / editor"><input className={input} list="md-publishers" value={f.publisher} onChange={set("publisher")} /></Field>
          <Field label="Published"><input className={input} value={f.published} onChange={set("published")} /></Field>
          <Field label="Language"><input className={input} value={f.language} onChange={set("language")} /></Field>
          <Field label="ISBN"><input className={input} value={f.isbn} onChange={set("isbn")} /></Field>
          <Field label="Pages"><input className={input} value={f.pageCount} onChange={set("pageCount")} /></Field>
        </div>
        <Field label="Genre (pick one; several can be separated with ;)">
          <input className={input} list="md-genres" value={f.genres} onChange={set("genres")} placeholder="e.g. Fantasy" />
        </Field>
        <datalist id="md-genres">{genreNames.map((n) => <option key={n} value={n} />)}</datalist>
        <datalist id="md-series">{seriesNames.map((n) => <option key={n} value={n} />)}</datalist>
        <datalist id="md-publishers">{publisherNames.map((n) => <option key={n} value={n} />)}</datalist>
        {book.subjects?.length > 0 && (
          <p className="-mt-1 text-[11px] leading-relaxed text-ink-faint">
            From the file’s tags: {book.subjects.slice(0, 12).join(" · ")}{book.subjects.length > 12 ? " …" : ""}
          </p>
        )}
        <Field label="Synopsis"><textarea className={`${input} min-h-[140px] resize-y`} value={f.description} onChange={set("description")} /></Field>
        <div className="flex items-center gap-2 pt-2">
          <button
            onClick={async () => { await api.resetMetadataLock(book.id); onClose(); }}
            title="Re-read metadata from the file on the next scan"
            className="btn-ghost flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs text-ink-soft"
          >
            <RotateCcw size={13} /> Re-read from file
          </button>
          <div className="flex-1" />
          <button onClick={onClose} className="btn-ghost rounded-lg px-4 py-2 text-sm">Cancel</button>
          <button onClick={save} disabled={saving} className="btn-accent rounded-lg px-4 py-2 text-sm font-semibold">{saving ? "Saving…" : "Save"}</button>
        </div>
      </div>
      )}
    </Drawer>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[11px] text-ink-faint">{label}</span>
      {children}
    </label>
  );
}

function toFields(b: BookDetail): Fields {
  return {
    title: b.title,
    authors: b.authors.join("; "),
    series: b.series ?? "",
    seriesIndex: b.seriesIndex != null ? String(b.seriesIndex) : "",
    publisher: b.publisher ?? "",
    published: b.published ?? "",
    language: b.language ?? "",
    isbn: b.isbn ?? "",
    genres: b.genres.join("; "),
    description: b.description ?? "",
    pageCount: b.pageCount ? String(b.pageCount) : "",
  };
}
