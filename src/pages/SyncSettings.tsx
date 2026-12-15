import { Cloud, FolderSync, Github, Loader2, RefreshCw, Unlink } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Toggle } from "../components/common/ui";
import { api } from "../lib/api";
import { relTime } from "../lib/format";
import { isTauri } from "../lib/platform";
import type { SyncStatus, WatchStatus } from "../lib/types";
import { useLibrary } from "../store/library";
import { useSettings } from "../store/settings";
import { useUI } from "../store/ui";

const METHODS: { id: SyncStatus["backend"]; label: string; hint: string; icon: React.ReactNode }[] = [
  { id: "off", label: "Off", hint: "Reading progress stays on this computer.", icon: <Unlink size={16} /> },
  { id: "folder", label: "Shared folder", hint: "iCloud Drive, OneDrive, Google Drive, Dropbox or a NAS. No account needed.", icon: <FolderSync size={16} /> },
  { id: "gist", label: "GitHub Gist", hint: "Syncs over the internet to a private Gist in your GitHub account.", icon: <Github size={16} /> },
];

function useSyncStatus() {
  const [status, setStatus] = useState<SyncStatus | null>(null);
  const refresh = useCallback(() => api.syncStatus().then(setStatus).catch(() => {}), []);
  useEffect(() => {
    refresh();
    if (!isTauri) return;
    let un: (() => void) | undefined;
    import("@tauri-apps/api/event").then(({ listen }) => listen("sync-status", () => refresh()).then((u) => (un = u)));
    const t = setInterval(refresh, 20_000);
    return () => { un?.(); clearInterval(t); };
  }, [refresh]);
  return { status, refresh };
}

export function SyncSettings() {
  const { status, refresh } = useSyncStatus();
  const toast = useUI((s) => s.showToast);
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState<null | "sync" | "token" | "method">(null);
  const [err, setErr] = useState<string | null>(null);

  if (!status) return <div className="px-5 py-4 text-sm text-ink-faint">Loading…</div>;

  const choose = async (backend: SyncStatus["backend"]) => {
    setErr(null);
    let folder: string | null = status.folder;
    if (backend === "folder") {
      if (!isTauri) return;
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({ directory: true, multiple: false, title: "Choose a synced folder (iCloud Drive, OneDrive, Dropbox…)" });
      if (typeof picked !== "string") return;
      folder = picked;
    }
    setBusy("method");
    try {
      await api.syncConfigure(backend, folder);
      await refresh();
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(null);
    }
  };

  const saveToken = async (value: string | null) => {
    setBusy("token");
    setErr(null);
    try {
      await api.syncSetToken(value);
      setToken("");
      await refresh();
      toast(value ? "GitHub connected" : "GitHub token removed");
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(null);
    }
  };

  const syncNow = async () => {
    setBusy("sync");
    setErr(null);
    try {
      const r = await api.syncNow();
      await useLibrary.getState().refreshBooks();
      toast(r.pulled || r.remoteOnly ? `Synced · ${r.pulled} updated from other devices` : "Everything is in sync");
    } catch (e) {
      setErr(String(e));
    } finally {
      setBusy(null);
      refresh();
    }
  };

  const canSync = status.backend === "folder" ? !!status.folder : status.backend === "gist" ? status.gistConnected : false;

  return (
    <>
      <div className="px-5 py-4">
        <div className="mb-1 text-sm">Sync reading progress, highlights &amp; notes</div>
        <div className="mb-3 text-xs text-ink-faint">
          Books are matched by ISBN or file fingerprint, never by file path, so the same book on your Mac and Windows PC lines up automatically.
        </div>
        <div className="grid grid-cols-3 gap-2">
          {METHODS.map((m) => (
            <button key={m.id} onClick={() => choose(m.id)} disabled={busy === "method"}
              className={`rounded-xl border p-3 text-left transition-colors ${status.backend === m.id ? "border-[var(--theme-accent)] bg-white/[0.04]" : "border-line hover:border-line-strong"}`}>
              <div className="flex items-center gap-2 text-sm font-medium">{m.icon}{m.label}</div>
              <div className="mt-1 text-[11.5px] leading-snug text-ink-faint">{m.hint}</div>
            </button>
          ))}
        </div>
      </div>

      {status.backend === "folder" && (
        <div className="flex items-center gap-3 px-5 py-3.5">
          <Cloud size={16} className="text-accent" />
          <span className="min-w-0 flex-1 truncate text-sm" title={status.folder ?? ""}>{status.folder ?? "No folder chosen"}</span>
          <button onClick={() => choose("folder")} className="btn-ghost rounded-lg px-3 py-1.5 text-xs">Change…</button>
        </div>
      )}

      {status.backend === "gist" && (
        <div className="px-5 py-4">
          {status.gistConnected ? (
            <div className="flex items-center gap-3">
              <Github size={16} className="text-accent" />
              <span className="flex-1 text-sm">Connected{status.gistId ? <span className="text-ink-faint"> · Gist {status.gistId.slice(0, 8)}…</span> : " · Gist is created on first sync"}</span>
              <button onClick={() => saveToken(null)} className="btn-ghost rounded-lg px-3 py-1.5 text-xs">Disconnect</button>
            </div>
          ) : (
            <>
              <div className="text-xs text-ink-faint">
                Create a GitHub <b>personal access token</b> with only the <code className="rounded bg-white/10 px-1">gist</code> scope, then paste it here on
                both computers. It’s stored in the macOS Keychain / Windows Credential Manager, not in Folio’s database.
              </div>
              <div className="mt-3 flex gap-2">
                <input type="password" value={token} onChange={(e) => setToken(e.target.value)} placeholder="ghp_… or github_pat_…" autoComplete="off" spellCheck={false}
                  className="min-w-0 flex-1 rounded-lg border border-line bg-black/30 px-3 py-1.5 font-mono text-sm outline-none focus:border-line-strong" />
                <button onClick={() => token.trim() && saveToken(token.trim())} disabled={!token.trim() || busy === "token"}
                  className="btn-accent flex items-center gap-2 rounded-lg px-3.5 py-1.5 text-sm font-semibold disabled:opacity-50">
                  {busy === "token" && <Loader2 size={14} className="animate-spin" />} Connect
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {status.backend !== "off" && (
        <div className="flex items-center gap-4 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-sm">
              {status.running || busy === "sync" ? "Syncing…" : status.lastSync ? `Last synced ${relTime(status.lastSync)}` : "Not synced yet"}
            </div>
            <div className="mt-0.5 text-xs text-ink-faint">
              Syncs on startup, every ~15 s while you read, when you add highlights, and when Folio closes. This device: {status.device}
            </div>
            {(err || status.lastError) && <div className="mt-1 text-xs text-rose-300">{err || status.lastError}</div>}
          </div>
          <button onClick={syncNow} disabled={!canSync || busy === "sync"} className="btn-accent flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-50">
            <RefreshCw size={15} className={busy === "sync" ? "animate-spin" : ""} /> Sync Now
          </button>
        </div>
      )}
    </>
  );
}

type EnrichProgress = { done: number; total: number; current: string | null };

/** Live "Enriching 4 / 15…" progress from the Rust metadata worker. */
function useEnrichProgress() {
  const [progress, setProgress] = useState<EnrichProgress | null>(null);
  useEffect(() => {
    if (!isTauri) return;
    let un: (() => void) | undefined;
    import("@tauri-apps/api/event").then(({ listen }) =>
      listen<EnrichProgress>("enrich-progress", (e) => setProgress(e.payload.total && e.payload.current ? e.payload : null)).then((u) => (un = u)));
    return () => un?.();
  }, []);
  return progress;
}

export function MetadataSettings() {
  const auto = useSettings((s) => s.autoFetchMetadata);
  const set = useSettings((s) => s.set);
  const toast = useUI((s) => s.showToast);
  const [metaDir, setMetaDir] = useState("");
  const [key, setKey] = useState<string>("");
  const [hasKey, setHasKey] = useState(false);

  useEffect(() => {
    api.appPaths().then((p) => setMetaDir(p.metadataDir ?? "")).catch(() => {});
    api.getSettings().then((s) => setHasKey(typeof s.googleBooksApiKey === "string" && !!s.googleBooksApiKey)).catch(() => {});
  }, []);

  const saveKey = async (v: string | null) => {
    await api.setSetting("googleBooksApiKey", v ?? "");
    setHasKey(!!v);
    setKey("");
    toast(v ? "Google Books API key saved" : "Google Books API key removed");
  };

  return (
    <>
      <div className="flex items-center gap-6 px-5 py-4">
        <div className="min-w-0 flex-1">
          <div className="text-sm">Fetch book info automatically</div>
          <div className="mt-0.5 text-xs text-ink-faint">
            For new and incomplete books, look up title, authors, publisher, date, language, pages, ISBN, subjects, synopsis and a cover
            on Open Library and Google Books (ISBN first, then title + author). Results are cached as JSON in {metaDir || "the app data folder"}.
          </div>
        </div>
        <Toggle checked={auto} onChange={(v) => set("autoFetchMetadata", v)} />
      </div>
      <div className="px-5 py-4">
        <div className="text-sm">Google Books API key <span className="text-ink-faint">(optional)</span></div>
        <div className="mt-0.5 text-xs text-ink-faint">
          Google Books often refuses requests without a key (“quota exceeded”); Open Library is used either way. A free key from
          Google Cloud Console → APIs &amp; Services → Credentials (enable “Books API”) makes Google results reliable.
        </div>
        <div className="mt-2 flex gap-2">
          {hasKey ? (
            <>
              <span className="flex-1 self-center text-sm text-accent">Key saved</span>
              <button onClick={() => saveKey(null)} className="btn-ghost rounded-lg px-3 py-1.5 text-xs">Remove</button>
            </>
          ) : (
            <>
              <input type="password" value={key} onChange={(e) => setKey(e.target.value)} placeholder="AIza…" autoComplete="off" spellCheck={false}
                className="min-w-0 flex-1 rounded-lg border border-line bg-black/30 px-3 py-1.5 font-mono text-sm outline-none focus:border-line-strong" />
              <button onClick={() => key.trim() && saveKey(key.trim())} disabled={!key.trim()} className="btn-ghost rounded-lg px-3 py-1.5 text-sm disabled:opacity-50">Save</button>
            </>
          )}
        </div>
      </div>
    </>
  );
}

/** Settings → Library: re-read every file and fetch details for books with gaps. */
export function ReparseAllRow() {
  const toast = useUI((s) => s.showToast);
  const progress = useEnrichProgress();
  const run = async () => {
    const n = await api.enrichMissing();
    toast(n ? `Re-parsing and fetching details for ${n} book${n === 1 ? "" : "s"}…` : "Every book already has complete details");
  };
  return (
    <div className="flex items-center gap-6 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-sm">Re-parse &amp; fetch metadata for all books</div>
        <div className="mt-0.5 truncate text-xs text-ink-faint">
          {progress
            ? `Enriching ${Math.min(progress.done + 1, progress.total)} / ${progress.total}… ${progress.current ?? ""}`
            : "Re-reads file names, embedded data and PDF copyright pages, then fills empty fields from Open Library / Google Books."}
        </div>
      </div>
      <button onClick={run} disabled={!!progress} className="btn-ghost flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm disabled:opacity-60">
        {progress ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />} Re-parse &amp; Fetch All
      </button>
    </div>
  );
}

/** Per-folder note on how changes are detected (native watch vs. periodic scan). */
export function useWatchStatus(dep: unknown) {
  const [ws, setWs] = useState<WatchStatus[]>([]);
  useEffect(() => {
    if (!isTauri) return;
    const t = setTimeout(() => api.watchStatus().then(setWs).catch(() => {}), 400);
    return () => clearTimeout(t);
  }, [dep]);
  return (path: string) => ws.find((w) => w.path === path);
}
