import { Download, Globe, ImagePlus, Loader2, RotateCcw } from "lucide-react";
import { useEffect, useState } from "react";
import { Drawer } from "../components/common/ui";
import { api } from "../lib/api";
import { isTauri } from "../lib/platform";
import type { BookDetail } from "../lib/types";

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

interface OnlineResult {
  source: string;
  title: string;
  authors: string[];
  publisher?: string;
  published?: string;
  description?: string;
  isbn?: string;
  pageCount?: number;
  genres?: string[];
  language?: string;
  coverUrl?: string;
}

const input = "w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none focus:border-[color-mix(in_srgb,var(--theme-accent)_60%,transparent)]";

async function searchGoogle(q: string): Promise<OnlineResult[]> {
  const r = await fetch(`https://www.googleapis.com/books/v1/volumes?maxResults=6&q=${encodeURIComponent(q)}`);
  const j = await r.json();
  return (j.items ?? []).map((it: any) => {
    const v = it.volumeInfo ?? {};
    const isbn = (v.industryIdentifiers ?? []).find((x: any) => x.type === "ISBN_13")?.identifier;
    return {
      source: "Google Books",
      title: v.title + (v.subtitle ? `: ${v.subtitle}` : ""),
      authors: v.authors ?? [],
      publisher: v.publisher,
      published: v.publishedDate,
      description: v.description,
      isbn,
      pageCount: v.pageCount,
      genres: v.categories,
      language: v.language,
      coverUrl: isbn ? `https://covers.openlibrary.org/b/isbn/${isbn}-L.jpg?default=false` : undefined,
    } as OnlineResult;
  });
}

async function searchOpenLibrary(q: string): Promise<OnlineResult[]> {
  const r = await fetch(`https://openlibrary.org/search.json?limit=6&q=${encodeURIComponent(q)}`);
  const j = await r.json();
  return (j.docs ?? []).map((d: any) => ({
    source: "Open Library",
    title: d.title,
    authors: d.author_name ?? [],
    publisher: d.publisher?.[0],
    published: d.first_publish_year ? String(d.first_publish_year) : undefined,
    isbn: d.isbn?.find((x: string) => x.length === 13),
    pageCount: d.number_of_pages_median,
    genres: d.subject?.slice(0, 4),
    language: d.language?.[0],
    coverUrl: d.cover_i ? `https://covers.openlibrary.org/b/id/${d.cover_i}-L.jpg` : undefined,
  }));
}

export function MetadataDrawer({ open, book, onClose, onSaved }: { open: boolean; book: BookDetail; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState<Fields>(() => toFields(book));
  const [results, setResults] = useState<OnlineResult[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [coverFrom, setCoverFrom] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setF(toFields(book));
      setResults(null);
      setError(null);
      setCoverFrom(null);
    }
  }, [open, book]);

  const set = (k: keyof Fields) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      const q = f.isbn ? `isbn:${f.isbn}` : `${f.title} ${f.authors.split(";")[0] ?? ""}`;
      const [g, o] = await Promise.allSettled([searchGoogle(q), searchOpenLibrary(f.isbn || `${f.title} ${f.authors.split(";")[0] ?? ""}`)]);
      const all = [...(g.status === "fulfilled" ? g.value : []), ...(o.status === "fulfilled" ? o.value : [])];
      setResults(all);
      if (!all.length) setError("No matches found online.");
    } catch (e) {
      setError(String(e));
    } finally {
      setSearching(false);
    }
  };

  const apply = (r: OnlineResult) => {
    setF({
      ...f,
      title: r.title || f.title,
      authors: r.authors.length ? r.authors.join("; ") : f.authors,
      publisher: r.publisher ?? f.publisher,
      published: r.published ?? f.published,
      description: r.description ?? f.description,
      isbn: r.isbn ?? f.isbn,
      pageCount: r.pageCount ? String(r.pageCount) : f.pageCount,
      genres: r.genres?.length ? r.genres.join("; ") : f.genres,
      language: r.language ?? f.language,
    });
    if (r.coverUrl) setCoverFrom(r.coverUrl);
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
      await api.updateBook(book.id, {
        title: f.title.trim() || book.title,
        authors: f.authors.trim(),
        series: f.series.trim() || null,
        seriesIndex: f.seriesIndex ? parseFloat(f.seriesIndex) : null,
        publisher: f.publisher.trim() || null,
        published: f.published.trim() || null,
        language: f.language.trim() || null,
        isbn: f.isbn.trim() || null,
        genres: f.genres.trim(),
        description: f.description.trim() || null,
        pageCount: f.pageCount ? parseInt(f.pageCount) : null,
      });
      if (coverFrom) {
        try {
          const blob = await (await fetch(coverFrom)).blob();
          const b64 = await new Promise<string>((res) => {
            const fr = new FileReader();
            fr.onload = () => res(String(fr.result));
            fr.readAsDataURL(blob);
          });
          await api.setCover(book.id, { dataBase64: b64 });
        } catch {
          /* cover download is best-effort */
        }
      }
      onSaved();
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <Drawer open={open} onClose={onClose} title="Edit Metadata">
      <div className="space-y-3">
        <div className="flex gap-2">
          <button onClick={search} disabled={searching} className="btn-ghost flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm">
            {searching ? <Loader2 size={15} className="animate-spin" /> : <Globe size={15} />} Fetch online
          </button>
          <button onClick={pickCover} className="btn-ghost flex flex-1 items-center justify-center gap-2 rounded-lg py-2 text-sm"><ImagePlus size={15} /> Custom cover</button>
        </div>
        {error && <div className="text-xs text-rose-300">{error}</div>}
        {results && results.length > 0 && (
          <div className="max-h-64 space-y-1.5 overflow-y-auto rounded-xl border border-line p-1.5">
            {results.map((r, i) => (
              <button key={i} onClick={() => apply(r)} className="flex w-full items-start gap-3 rounded-lg p-2 text-left hover:bg-white/5">
                {r.coverUrl ? <img src={r.coverUrl} alt="" className="h-14 w-10 rounded object-cover" /> : <div className="h-14 w-10 rounded bg-white/5" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm">{r.title}</div>
                  <div className="truncate text-xs text-ink-faint">{r.authors.join(", ")} · {r.published ?? "—"}</div>
                  <div className="text-[10px] text-ink-faint">{r.source}</div>
                </div>
                <Download size={14} className="mt-1 text-ink-faint" />
              </button>
            ))}
          </div>
        )}
        {coverFrom && <div className="text-xs text-accent">Cover will be downloaded when you save.</div>}

        <Field label="Title"><input className={input} value={f.title} onChange={set("title")} /></Field>
        <Field label="Authors (separate with ;)"><input className={input} value={f.authors} onChange={set("authors")} /></Field>
        <div className="grid grid-cols-[1fr_90px] gap-2">
          <Field label="Series"><input className={input} value={f.series} onChange={set("series")} /></Field>
          <Field label="#"><input className={input} value={f.seriesIndex} onChange={set("seriesIndex")} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <Field label="Publisher"><input className={input} value={f.publisher} onChange={set("publisher")} /></Field>
          <Field label="Published"><input className={input} value={f.published} onChange={set("published")} /></Field>
          <Field label="Language"><input className={input} value={f.language} onChange={set("language")} /></Field>
          <Field label="ISBN"><input className={input} value={f.isbn} onChange={set("isbn")} /></Field>
          <Field label="Pages"><input className={input} value={f.pageCount} onChange={set("pageCount")} /></Field>
        </div>
        <Field label="Genres (separate with ;)"><input className={input} value={f.genres} onChange={set("genres")} /></Field>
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
