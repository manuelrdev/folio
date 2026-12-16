import { useEffect, useMemo, useState } from "react";
import { api, type GroupKind } from "../../lib/api";
import { useLibrary } from "../../store/library";
import { Modal } from "./ui";

const input =
  "w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none focus:border-[color-mix(in_srgb,var(--theme-accent)_60%,transparent)]";

export const GROUP_LABEL: Record<GroupKind, string> = { genre: "Genre", series: "Series", publisher: "Publisher" };

let genreCache: string[] | null = null;
/** Curated genres plus every genre / series / publisher already in the library. */
export function useGroupNames(kind: GroupKind): string[] {
  const books = useLibrary((s) => s.books);
  const [canonical, setCanonical] = useState<string[]>(genreCache ?? []);
  useEffect(() => {
    if (kind !== "genre" || genreCache) return;
    api.canonicalGenres().then((g) => setCanonical((genreCache = g ?? []))).catch(() => {});
  }, [kind]);
  return useMemo(() => {
    const names = new Map<string, string>();
    const add = (n: string | null | undefined) => n && !names.has(n.toLowerCase()) && names.set(n.toLowerCase(), n);
    for (const b of books) {
      if (kind === "genre") b.genres.forEach(add);
      else add(kind === "series" ? b.series : b.publisher);
    }
    if (kind === "genre") canonical.forEach(add);
    return [...names.values()].sort((a, b) => a.localeCompare(b));
  }, [books, kind, canonical]);
}

/**
 * Rename / merge a group (`from` set) or assign a value to selected books (`ids` set).
 * Picking a name that already exists merges into it.
 */
export function GroupDialog({ kind, from, ids, onClose, onDone }: {
  kind: GroupKind | null;
  from?: string;
  ids?: number[];
  onClose: () => void;
  onDone?: (value: string) => void;
}) {
  const names = useGroupNames(kind ?? "genre");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setValue(from ?? "");
    setError(null);
  }, [kind, from]);
  if (!kind) return null;

  const label = GROUP_LABEL[kind];
  const target = value.trim();
  const merging = !!from && target.toLowerCase() !== from.toLowerCase() && names.some((n) => n.toLowerCase() === target.toLowerCase());
  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      if (from != null) await api.renameGroup(kind, from, target);
      else await api.assignGroup(kind, ids ?? [], target);
      onDone?.(target);
      onClose();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const title = from != null ? `Rename or merge ${label.toLowerCase()}` : `Set ${label.toLowerCase()} for ${ids?.length ?? 0} book${ids?.length === 1 ? "" : "s"}`;

  return (
    <Modal open onClose={onClose} title={title}>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (!busy) save(); }}>
        {from != null && <p className="text-sm text-ink-soft">Every book in “{from}” moves to the name below. Pick an existing {label.toLowerCase()} to merge them.</p>}
        <input className={input} list={`group-names-${kind}`} value={value} onChange={(e) => setValue(e.target.value)} autoFocus
          placeholder={kind === "genre" ? "e.g. Fantasy" : kind === "series" ? "e.g. Harry Potter" : "e.g. Pearson"} />
        <datalist id={`group-names-${kind}`}>{names.map((n) => <option key={n} value={n} />)}</datalist>
        <div className="min-h-5 text-xs text-ink-faint">
          {error ? <span className="text-red-400">{error}</span>
            : merging ? `Merges into the existing ${label.toLowerCase()} “${target}”.`
            : !target ? (from != null ? `Leave empty to remove this ${label.toLowerCase()} from its books.` : `Leave empty to clear the ${label.toLowerCase()}.`)
            : null}
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-lg px-3 py-1.5 text-sm text-ink-soft hover:bg-white/10">Cancel</button>
          <button type="submit" disabled={busy || (from != null && target === from)}
            className="btn-accent rounded-lg px-4 py-1.5 text-sm font-semibold disabled:opacity-40">
            {merging ? "Merge" : from != null ? "Rename" : "Apply"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
