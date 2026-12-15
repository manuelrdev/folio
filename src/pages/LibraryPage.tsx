import { ArrowUpDown, Pencil, Search, Library as LibIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { BookGrid } from "../components/common/BookGrid";
import { Icon } from "../components/common/Icon";
import { Empty } from "../components/common/ui";
import { useT } from "../lib/i18n";
import { matchScope } from "../lib/scopes";
import type { Book } from "../lib/types";
import { useLibrary } from "../store/library";
import type { Route } from "../store/router";
import { useUI } from "../store/ui";

type Sort = "added" | "title" | "author" | "recent" | "progress" | "rating" | "series";
const SORTS: { id: Sort; label: string }[] = [
  { id: "added", label: "Date added" },
  { id: "recent", label: "Recently read" },
  { id: "title", label: "Title" },
  { id: "author", label: "Author" },
  { id: "series", label: "Series order" },
  { id: "progress", label: "Progress" },
  { id: "rating", label: "Rating" },
];
const STATUSES = ["all", "unread", "reading", "completed"] as const;

export function LibraryPage({ route }: { route: Route }) {
  const t = useT();
  const books = useLibrary((s) => s.books);
  const scopes = useLibrary((s) => s.scopes);
  const collections = useLibrary((s) => s.collections);
  const openScopeEditor = useUI((s) => s.openScopeEditor);
  const [sort, setSort] = useState<Sort>(route.name === "filter" && route.kind === "series" ? "series" : "added");
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("all");
  const [q, setQ] = useState("");

  const { title, subtitle, list, icon, edit } = useMemo(() => {
    let list: Book[] = books;
    let title = "";
    let subtitle = "";
    let icon: React.ReactNode = <LibIcon size={20} />;
    let edit: (() => void) | null = null;
    if (route.name === "library") {
      const k = route.kind;
      title = { audio: t("audiobooks"), book: t("books"), comic: t("comics"), multi: t("multi"), all: "All Items" }[k];
      list = k === "all" ? books : k === "multi" ? books.filter((b) => b.formats.length > 1) : books.filter((b) => b.categories.includes(k));
    } else if (route.name === "scope") {
      const s = scopes.find((x) => x.id === route.id);
      title = s?.name ?? "Smart Scope";
      subtitle = "Smart Scope";
      icon = <Icon name={s?.icon} size={20} />;
      list = s ? books.filter((b) => matchScope(b, s.rules)) : [];
      if (s) edit = () => openScopeEditor(s);
    } else if (route.name === "collection") {
      const c = collections.find((x) => x.id === route.id);
      title = c?.name ?? "Collection";
      subtitle = "Collection";
      const ids = new Set(c?.bookIds ?? []);
      list = books.filter((b) => ids.has(b.id));
    } else if (route.name === "filter") {
      title = route.value;
      subtitle = { author: "Author", genre: "Genre", series: "Series" }[route.kind];
      list = books.filter((b) =>
        route.kind === "author" ? b.authors.includes(route.value) : route.kind === "genre" ? b.genres.includes(route.value) : b.series === route.value,
      );
    }
    return { title, subtitle, list, icon, edit };
  }, [route, books, scopes, collections, t, openScopeEditor]);

  const shown = useMemo(() => {
    const query = q.trim().toLowerCase();
    let l = list.filter((b) => (status === "all" ? true : status === "reading" ? b.status === "reading" || b.status === "rereading" : b.status === status));
    if (query) l = l.filter((b) => b.title.toLowerCase().includes(query) || b.authors.some((a) => a.toLowerCase().includes(query)));
    const by: Record<Sort, (a: Book, b: Book) => number> = {
      added: (a, b) => b.dateAdded - a.dateAdded,
      recent: (a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0),
      title: (a, b) => a.title.localeCompare(b.title, undefined, { numeric: true }),
      author: (a, b) => (a.authors[0] ?? "").localeCompare(b.authors[0] ?? ""),
      series: (a, b) => (a.series ?? "").localeCompare(b.series ?? "") || (a.seriesIndex ?? 0) - (b.seriesIndex ?? 0) || a.title.localeCompare(b.title, undefined, { numeric: true }),
      progress: (a, b) => b.progress - a.progress,
      rating: (a, b) => b.rating - a.rating,
    };
    return [...l].sort(by[sort]);
  }, [list, status, q, sort]);

  return (
    <div className="px-10 pb-16 pt-12">
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[color-mix(in_srgb,var(--theme-accent)_16%,transparent)] text-accent">{icon}</div>
          <div>
            {subtitle && <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{subtitle}</div>}
            <h1 className="flex items-center gap-2 text-[28px] font-semibold tracking-tight">
              {title}
              {edit && <button onClick={edit} className="rounded-md p-1 text-ink-faint hover:bg-white/10 hover:text-ink" aria-label="Edit"><Pencil size={15} /></button>}
            </h1>
          </div>
          <span className="ml-1 mt-5 text-sm text-ink-faint">{shown.length} item{shown.length === 1 ? "" : "s"}</span>
        </div>
        <div className="flex items-center gap-2">
          <div className="glass flex items-center gap-2 rounded-xl px-3 py-1.5">
            <Search size={14} className="text-ink-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter…" className="w-40 bg-transparent text-sm outline-none placeholder:text-ink-faint" />
          </div>
          <div className="glass flex rounded-xl p-1">
            {STATUSES.map((s) => (
              <button key={s} onClick={() => setStatus(s)}
                className={`rounded-lg px-2.5 py-1 text-xs capitalize ${status === s ? "bg-white/10 text-ink" : "text-ink-soft hover:text-ink"}`}>{s}</button>
            ))}
          </div>
          <label className="glass flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm text-ink-soft">
            <ArrowUpDown size={14} />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-transparent text-ink outline-none">
              {SORTS.map((s) => <option key={s.id} value={s.id} className="bg-elevated">{s.label}</option>)}
            </select>
          </label>
        </div>
      </header>
      {shown.length ? (
        <BookGrid books={shown} key={JSON.stringify(route)} />
      ) : (
        <Empty icon={<LibIcon size={24} />} title="Nothing here yet">
          {route.name === "collection" ? "Add books to this collection from their detail page." : "Try a different filter, or add more folders in Settings."}
        </Empty>
      )}
    </div>
  );
}
