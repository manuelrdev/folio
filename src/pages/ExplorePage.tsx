import { Pencil, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { Cover } from "../components/common/Cover";
import { GroupDialog } from "../components/common/GroupDialog";
import type { GroupKind } from "../lib/api";
import { useScrollElement } from "../components/common/ScrollContext";
import { useT } from "../lib/i18n";
import type { Book } from "../lib/types";
import { useLibrary } from "../store/library";
import { useRouter } from "../store/router";

type Kind = "authors" | "genres" | "series" | "publishers";
const FILTER: Record<Kind, "author" | "genre" | "series" | "publisher"> = { authors: "author", genres: "genre", series: "series", publishers: "publisher" };
const EDITABLE: Partial<Record<Kind, GroupKind>> = { genres: "genre", series: "series", publishers: "publisher" };

export function ExplorePage({ kind }: { kind: Kind }) {
  const t = useT();
  const books = useLibrary((s) => s.books);
  const go = useRouter((s) => s.go);
  const scrollEl = useScrollElement();
  const [q, setQ] = useState("");
  const [renaming, setRenaming] = useState<string | null>(null);
  const editKind = EDITABLE[kind];

  const groups = useMemo(() => {
    // case-insensitive groups, shown under their first spelling
    const map = new Map<string, [string, Book[]]>();
    for (const b of books) {
      const keys = kind === "authors" ? b.authors : kind === "genres" ? b.genres : kind === "series" ? (b.series ? [b.series] : []) : b.publisher ? [b.publisher] : [];
      for (const k of keys) {
        const key = k.toLowerCase();
        if (!map.has(key)) map.set(key, [k, []]);
        map.get(key)![1].push(b);
      }
    }
    const query = q.trim().toLowerCase();
    return [...map.values()]
      .filter(([k]) => !query || k.toLowerCase().includes(query))
      .sort((a, b) => (kind === "authors" ? a[0].localeCompare(b[0]) : b[1].length - a[1].length || a[0].localeCompare(b[0])));
  }, [books, kind, q]);

  const cols = 3;
  const rows = Math.ceil(groups.length / cols);
  const v = useVirtualizer({ count: rows, getScrollElement: () => scrollEl, estimateSize: () => 132, overscan: 4, scrollMargin: 150 });

  return (
    <div className="px-10 pb-16 pt-12">
      <header className="mb-6 flex items-end justify-between">
        <div>
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-faint">{t("explore")}</div>
          <h1 className="text-[28px] font-semibold tracking-tight">{t(kind)} <span className="text-base font-normal text-ink-faint">{groups.length}</span></h1>
        </div>
        <div className="glass flex items-center gap-2 rounded-xl px-3 py-1.5">
          <Search size={14} className="text-ink-faint" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Filter ${kind}…`} className="w-48 bg-transparent text-sm outline-none placeholder:text-ink-faint" />
        </div>
      </header>
      <div className="relative" style={{ height: v.getTotalSize() }}>
        {v.getVirtualItems().map((row) => (
          <div key={row.key} className="absolute left-0 grid w-full grid-cols-3 gap-4" style={{ top: row.start - 150, height: 116 }}>
            {groups.slice(row.index * cols, row.index * cols + cols).map(([name, list]) => (
              <button
                key={name}
                onClick={() => go({ name: "filter", kind: FILTER[kind], value: name })}
                className="glass group relative flex items-center gap-4 rounded-2xl p-3 text-left transition-colors hover:border-line-strong"
              >
                {editKind && (
                  <span role="button" tabIndex={0} aria-label={`Rename or merge ${name}`} title="Rename or merge"
                    onClick={(e) => { e.stopPropagation(); setRenaming(name); }}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setRenaming(name); } }}
                    className="absolute right-2 top-2 rounded-md p-1.5 text-ink-faint opacity-0 transition-opacity hover:bg-white/10 hover:text-ink focus-visible:opacity-100 group-hover:opacity-100">
                    <Pencil size={13} />
                  </span>
                )}
                <div className="relative h-[92px] w-[100px] shrink-0">
                  {list.slice(0, 3).map((b, i) => (
                    <div key={b.id} className="absolute top-0 w-[60px] shadow-lg transition-transform duration-300 group-hover:-translate-y-1"
                      style={{ left: i * 20, zIndex: 3 - i, transform: `rotate(${(i - 1) * 4}deg)` }}>
                      <Cover book={b} rounded="rounded-md" />
                    </div>
                  ))}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-[14px] font-semibold">{name}</div>
                  <div className="text-xs text-ink-faint">{list.length} item{list.length === 1 ? "" : "s"}</div>
                </div>
              </button>
            ))}
          </div>
        ))}
      </div>
      {editKind && renaming != null && <GroupDialog kind={editKind} from={renaming} onClose={() => setRenaming(null)} />}
    </div>
  );
}
