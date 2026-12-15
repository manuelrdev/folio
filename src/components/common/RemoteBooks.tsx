import { FileSearch, Laptop, Monitor } from "lucide-react";
import { useEffect, useState } from "react";
import { api } from "../../lib/api";
import { relTime } from "../../lib/format";
import { isTauri } from "../../lib/platform";
import type { SyncBook } from "../../lib/types";
import { useLibrary } from "../../store/library";
import { useUI } from "../../store/ui";
import { ProgressBar } from "./ui";

const EXTS = ["epub", "pdf", "mobi", "azw3", "azw", "fb2", "cbz", "cbr", "cb7", "m4b", "m4a", "mp3"];

function where(b: SyncBook) {
  if (b.format === "pdf" && b.location && /^\d+$/.test(b.location)) return `Page ${b.location}${b.pageCount ? ` of ${b.pageCount}` : ""}`;
  if (b.duration && b.progress) {
    const s = Math.round(b.duration * b.progress);
    return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m in`;
  }
  return `${Math.round(b.progress * 100)}%`;
}

/** Books you're reading on another device that aren't linked to a local file yet. */
export function RemoteBooks() {
  const books = useLibrary((s) => s.books);
  const toast = useUI((s) => s.showToast);
  const [items, setItems] = useState<SyncBook[]>([]);

  useEffect(() => {
    api.remoteBooks().then(setItems).catch(() => setItems([]));
  }, [books]);

  if (!items.length) return null;

  const locate = async (b: SyncBook) => {
    if (!isTauri) return;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false, title: `Locate “${b.title}” on this computer`, filters: [{ name: "Books", extensions: EXTS }] });
    if (typeof path !== "string") return;
    try {
      await api.linkRemoteBook(b.syncId, path);
      toast("Linked. Your progress from the other device will be applied after indexing.");
      setItems((xs) => xs.filter((x) => x.syncId !== b.syncId));
    } catch (e) {
      toast(String(e));
    }
  };

  return (
    <section className="mb-10">
      <div className="mb-3 flex items-baseline gap-3">
        <h2 className="text-[19px] font-semibold tracking-tight">Reading on your other devices</h2>
        <span className="text-[12px] text-ink-faint">Synced, not yet on this computer</span>
      </div>
      <div className="no-scrollbar -mx-10 flex gap-4 overflow-x-auto px-10 pb-2">
        {items.map((b) => (
          <div key={b.syncId} className="glass flex w-[330px] shrink-0 gap-3.5 rounded-2xl p-3.5">
            <div className="relative h-[120px] w-[80px] shrink-0 overflow-hidden rounded-lg bg-gradient-to-br from-white/10 to-white/[0.02]">
              {b.coverUrl ? (
                <img src={b.coverUrl} alt="" className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer"
                  onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
              ) : (
                <div className="flex h-full items-center p-2 text-center font-serif text-[11px] leading-tight text-ink-soft">{b.title}</div>
              )}
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              <div className="line-clamp-2 text-[14px] font-semibold leading-snug">{b.title}</div>
              <div className="truncate text-[12px] text-ink-soft">{b.authors.join(", ") || "Unknown author"}</div>
              <div className="mt-1 flex items-center gap-1.5 text-[11px] text-ink-faint">
                {/windows/i.test(b.device) ? <Monitor size={11} /> : <Laptop size={11} />}
                {b.device.replace(/-[0-9a-f]{6}$/, "")} · {relTime(b.updatedAt)}
              </div>
              <div className="mt-auto">
                <div className="mb-1 flex justify-between text-[11px] tabular-nums text-ink-soft">
                  <span>{where(b)}</span><span>{Math.round(b.progress * 100)}%</span>
                </div>
                <ProgressBar value={b.progress} />
                <button onClick={() => locate(b)} className="btn-ghost mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[12px]">
                  <FileSearch size={13} /> Locate File
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
