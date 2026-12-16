import { ArrowUpDown, CheckSquare, Pencil, Search, X, Library as LibIcon } from "lucide-react";
import { useMemo, useState } from "react";
import { BookGrid } from "../components/common/BookGrid";
import { Icon } from "../components/common/Icon";
import { GroupDialog } from "../components/common/GroupDialog";
import { Empty } from "../components/common/ui";
import type { GroupKind } from "../lib/api";
import { useT } from "../lib/i18n";
import { matchScope } from "../lib/scopes";
import type { Book } from "../lib/types";
import { useLibrary } from "../store/library";
import { useRouter, type Route } from "../store/router";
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
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [dialog, setDialog] = useState<null | { kind: GroupKind; from?: string }>(null);
  const toggle = (id: number) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const endSelect = () => { setSelecting(false); setSelected(new Set()); };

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
      subtitle = { author: "Author", genre: "Genre", series: "Series", publisher: "Publisher" }[route.kind];
      const v = route.value.toLowerCase();
      const eq = (x: string | null) => (x ?? "").toLowerCase() === v;
      list = books.filter((b) =>
        route.kind === "author" ? b.authors.includes(route.value)
          : route.kind === "genre" ? b.genres.some(eq)
          : route.kind === "series" ? eq(b.series)
          : eq(b.publisher),
      );
      if (route.kind !== "author") {
        const kind = route.kind;
        edit = () => setDialog({ kind, from: route.value });
      }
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
      series: (a, b) => (a.series ?? "").localeCompare(b.series ?? "") || (a.seriesIndex ?? 1e9) - (b.seriesIndex ?? 1e9) || a.title.localeCompare(b.title, undefined, { numeric: true }),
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
          <button onClick={() => (selecting ? endSelect() : setSelecting(true))}
            className={`glass flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-sm ${selecting ? "text-accent" : "text-ink-soft hover:text-ink"}`}>
            <CheckSquare size={14} /> {selecting ? "Done" : "Select"}
          </button>
          <label className="glass flex items-center gap-2 rounded-xl px-3 py-1.5 text-sm text-ink-soft">
            <ArrowUpDown size={14} />
            <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} className="bg-transparent text-ink outline-none">
              {SORTS.map((s) => <option key={s.id} value={s.id} className="bg-elevated">{s.label}</option>)}
            </select>
          </label>
        </div>
      </header>
      {shown.length ? (
        <BookGrid books={shown} key={JSON.stringify(route)} selected={selecting ? selected : undefined} onToggle={selecting ? toggle : undefined} />
      ) : (
        <Empty icon={<LibIcon size={24} />} title="Nothing here yet">
          {route.name === "collection" ? "Add books to this collection from their detail page." : "Try a different filter, or add more folders in Settings."}
        </Empty>
      )}
      {selecting && (
        <div className="glass-strong fixed bottom-6 left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-2xl px-3 py-2 shadow-2xl">
          <span className="px-2 text-sm text-ink-soft">{selected.size} selected</span>
          <button onClick={() => setSelected(new Set(shown.map((b) => b.id)))} className="rounded-lg px-2.5 py-1.5 text-sm text-ink-soft hover:bg-white/10 hover:text-ink">All</button>
          <span className="h-5 w-px bg-white/15" />
          {(["genre", "series", "publisher"] as const).map((k) => (
            <button key={k} disabled={!selected.size} onClick={() => setDialog({ kind: k })}
              className="rounded-lg px-2.5 py-1.5 text-sm text-ink hover:bg-white/10 disabled:opacity-40">
              Set {k}
            </button>
          ))}
          <button onClick={endSelect} aria-label="End selection" className="rounded-lg p-1.5 text-ink-faint hover:bg-white/10 hover:text-ink"><X size={15} /></button>
        </div>
      )}
      {dialog && (
        <GroupDialog kind={dialog.kind} from={dialog.from} ids={dialog.from == null ? [...selected] : undefined}
          onClose={() => setDialog(null)}
          onDone={(value) => {
            if (dialog.from != null && route.name === "filter") {
              if (value) useRouter.getState().go({ name: "filter", kind: route.kind, value });
              else useRouter.getState().go({ name: "explore", kind: route.kind === "series" ? "series" : route.kind === "genre" ? "genres" : "publishers" });
            } else endSelect();
          }} />
      )}
    </div>
  );
}
