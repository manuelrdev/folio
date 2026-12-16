import { Check, Download, Folder, FolderPlus, ImagePlus, RefreshCw, Trash2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { PICTURES } from "../components/backdrop/AmbientBackdrop";
import { Card, Toggle } from "../components/common/ui";
import { api } from "../lib/api";
import { DEFAULT_ACCENTS } from "../lib/color";
import { addFolderViaDialog } from "../lib/folders";
import { eyeComfortColor } from "../readers/eyeComfort";
import { LANGS } from "../lib/i18n";
import { fileSrc, isTauri } from "../lib/platform";
import { useLibrary } from "../store/library";
import { useSettings, type BackdropPreset, type PictureId, type ReaderTheme } from "../store/settings";
import { useUpdater } from "../store/updater";
import { MetadataSettings, ReparseAllRow, SyncSettings, useWatchStatus } from "./SyncSettings";

function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="mb-8">
      <h2 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.12em] text-ink-faint">{title}</h2>
      <Card className="divide-y divide-line">{children}</Card>
    </section>
  );
}

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center gap-6 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-sm">{label}</div>
        {hint && <div className="mt-0.5 text-xs text-ink-faint">{hint}</div>}
      </div>
      {children}
    </div>
  );
}

const PRESETS: { id: BackdropPreset; label: string; preview: string }[] = [
  { id: "galaxy", label: "Galaxy", preview: "radial-gradient(circle at 60% 40%, #ffe9c4 0 6%, #10d9a8 12%, #1d6f86 30%, #05080d 65%)" },
  { id: "starfield", label: "Starfield", preview: "radial-gradient(1px 1px at 20% 30%, #fff, transparent), radial-gradient(1px 1px at 70% 60%, #fff, transparent), radial-gradient(1.5px 1.5px at 40% 80%, #10d9a8, transparent), linear-gradient(#0b1322, #070a0f)" },
  { id: "aurora", label: "Aurora Mesh", preview: "radial-gradient(circle at 20% 20%, #10d9a8aa, transparent 50%), radial-gradient(circle at 80% 30%, #3b82f6aa, transparent 50%), radial-gradient(circle at 50% 90%, #7c3aedaa, transparent 50%), #070a10" },
  { id: "picture", label: "Picture", preview: "" },
];

export function SettingsPage() {
  const s = useSettings();
  const updater = useUpdater();
  const scan = useLibrary((x) => x.scan);
  const [folders, setFolders] = useState<string[]>([]);
  const [dataDir, setDataDir] = useState("");
  const watchOf = useWatchStatus(folders.join("|") + scan.running);

  const refreshFolders = () => api.getLibraryFolders().then(setFolders);
  useEffect(() => {
    refreshFolders();
    api.appPaths().then((p) => setDataDir(p.dataDir));
  }, [scan.running]);

  const pickCustom = async () => {
    if (!isTauri) return;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const path = await open({ multiple: false, filters: [{ name: "Images", extensions: ["jpg", "jpeg", "png", "webp"] }] });
    if (typeof path === "string") {
      s.set("customBackdrop", path);
      s.set("picture", "custom");
      s.set("backdrop", "picture");
    }
  };

  return (
    <div className="mx-auto max-w-4xl px-10 pb-16 pt-12">
      <h1 className="mb-8 text-[28px] font-semibold tracking-tight">Settings</h1>

      <Section title="Library Folders">
        {folders.map((f) => (
          <div key={f} className="flex items-center gap-3 px-5 py-3.5">
            <Folder size={16} className="text-accent" />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-sm" title={f}>{f}</span>
              {watchOf(f) && watchOf(f)!.mode !== "watch" && (
                <span className="block truncate text-[11px] text-ink-faint" title={watchOf(f)!.reason ?? ""}>
                  {watchOf(f)!.mode === "missing" ? "Not reachable right now (drive unplugged?). Books stay in your library." : `Checked for changes every few minutes (${watchOf(f)!.reason})`}
                </span>
              )}
            </span>
            <button onClick={async () => setFolders(await api.removeLibraryFolder(f))} className="rounded-lg p-2 text-ink-faint hover:bg-white/10 hover:text-rose-300" aria-label="Remove folder">
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <div className="flex gap-2 px-5 py-3.5">
          <button onClick={async () => { await addFolderViaDialog(); refreshFolders(); }} className="btn-accent flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold">
            <FolderPlus size={15} /> Add folder
          </button>
          <button onClick={() => api.rescan()} className="btn-ghost flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm">
            <RefreshCw size={15} className={scan.running ? "animate-spin" : ""} /> {scan.running ? "Scanning…" : "Rescan now"}
          </button>
        </div>
        <ReparseAllRow />
      </Section>

      <Section title="Book Info" id="metadata">
        <MetadataSettings />
      </Section>

      <Section title="Sync" id="sync">
        <SyncSettings />
      </Section>

      <Section title="Appearance">
        <div className="px-5 py-4">
          <div className="mb-3 text-sm">Animated background</div>
          <div className="grid grid-cols-4 gap-3">
            {PRESETS.map((p) => (
              <button key={p.id} onClick={() => s.set("backdrop", p.id)}
                className={`overflow-hidden rounded-xl border text-left transition-colors ${s.backdrop === p.id ? "border-[var(--theme-accent)]" : "border-line hover:border-line-strong"}`}>
                <div className="relative h-20" style={{ background: p.preview || `url(${PICTURES[s.picture === "custom" ? "galaxy" : s.picture].src}) center/cover` }}>
                  {s.backdrop === p.id && <span className="absolute right-2 top-2 rounded-full bg-accent p-0.5 text-[var(--theme-accent-ink)]"><Check size={12} /></span>}
                </div>
                <div className="px-3 py-2 text-xs">{p.label}</div>
              </button>
            ))}
          </div>
          {s.backdrop === "picture" && (
            <div className="mt-4 grid grid-cols-6 gap-2">
              {(Object.keys(PICTURES) as Exclude<PictureId, "custom">[]).map((id) => (
                <button key={id} onClick={() => s.set("picture", id)} title={PICTURES[id].label}
                  className={`h-16 overflow-hidden rounded-lg border-2 ${s.picture === id ? "border-[var(--theme-accent)]" : "border-transparent"}`}>
                  <img src={PICTURES[id].src} alt={PICTURES[id].label} className="h-full w-full object-cover" />
                </button>
              ))}
              <button onClick={pickCustom}
                className={`flex h-16 items-center justify-center overflow-hidden rounded-lg border-2 border-dashed ${s.picture === "custom" ? "border-[var(--theme-accent)]" : "border-line"} text-ink-faint hover:text-ink`}>
                {s.customBackdrop && s.picture === "custom" ? <img src={fileSrc(s.customBackdrop)} alt="Custom" className="h-full w-full object-cover" /> : <ImagePlus size={18} />}
              </button>
            </div>
          )}
        </div>
        <Row label="Accent colour" hint="Used when no book is selected">
          <div className="flex items-center gap-1.5">
            {DEFAULT_ACCENTS.map((c) => (
              <button key={c} onClick={() => s.set("accent", c)} aria-label={c}
                className={`h-6 w-6 rounded-full ring-offset-2 ring-offset-[#111720] ${s.accent === c ? "ring-2 ring-white/70" : ""}`} style={{ background: c }} />
            ))}
            <input type="color" value={s.accent} onChange={(e) => s.set("accent", e.target.value)} className="h-7 w-8 cursor-pointer rounded bg-transparent" />
          </div>
        </Row>
        <Row label="Tint theme on hover" hint="Preview a book’s colours when hovering its cover">
          <Toggle checked={s.hoverTint} onChange={(v) => s.set("hoverTint", v)} />
        </Row>
        <Row label="Reduced Motion / Eco Mode" hint="Pause background animation and turn off translucency blur to save battery and GPU">
          <Toggle checked={s.ecoMode} onChange={(v) => s.set("ecoMode", v)} />
        </Row>
        <Row label="Language">
          <select value={s.language} onChange={(e) => s.set("language", e.target.value as typeof s.language)} className="rounded-lg border border-line bg-black/30 px-3 py-1.5 text-sm">
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </Row>
      </Section>

      <Section title="Reading">
        <Row label="Default reader theme">
          <select value={s.reader.theme} onChange={(e) => s.set("reader", { ...s.reader, theme: e.target.value as ReaderTheme })} className="rounded-lg border border-line bg-black/30 px-3 py-1.5 text-sm">
            <option value="paper">Paper White</option>
            <option value="sepia">Warm Sepia</option>
            <option value="slate">Slate Dark</option>
            <option value="oled">Pure OLED Black</option>
          </select>
        </Row>
        <Row label="Eye Comfort Mode" hint="Warm, low-blue reading light over books, PDFs and comics (also in the reader toolbar)">
          <Toggle checked={s.eyeComfort} onChange={(v) => s.set("eyeComfort", v)} label="Eye Comfort Mode" />
        </Row>
        <Row label="Eye Comfort warmth" hint="From a subtle warm cream to deep amber">
          <div className="flex items-center gap-3">
            <span className="h-4 w-4 rounded-full ring-1 ring-white/20" style={{ background: eyeComfortColor(0) }} />
            <input type="range" min={0} max={1} step={0.05} value={s.eyeComfortWarmth} disabled={!s.eyeComfort}
              onChange={(e) => s.set("eyeComfortWarmth", +e.target.value)}
              className="w-40 cursor-pointer accent-amber-500 disabled:cursor-default disabled:opacity-40" aria-label="Eye Comfort warmth" />
            <span className="h-4 w-4 rounded-full ring-1 ring-white/20" style={{ background: eyeComfortColor(1) }} />
          </div>
        </Row>
        <Row label="PDF dark mode" hint="Smart colour inversion for PDFs">
          <Toggle checked={s.pdfInvert} onChange={(v) => s.set("pdfInvert", v)} />
        </Row>
        <Row label="Yearly goal">
          <input type="number" min={1} value={s.yearlyGoal} onChange={(e) => s.set("yearlyGoal", Math.max(1, +e.target.value || 1))} className="w-20 rounded-lg border border-line bg-black/30 px-3 py-1.5 text-sm" />
        </Row>
      </Section>

      <Section title="About & Updates" id="updates">
        <div className="flex items-center gap-5 px-5 py-5">
          <img src="/logo.png" alt="Folio" className="h-14 w-14 rounded-2xl" />
          <div className="flex-1">
            <div className="text-base font-semibold">Folio</div>
            <div className="text-sm text-ink-soft">Version {updater.current}</div>
            {updater.status === "none" && <div className="mt-1 text-xs text-accent">You’re on the latest version.</div>}
            {updater.status === "error" && <div className="mt-1 max-w-md truncate text-xs text-rose-300" title={updater.error ?? ""}>Update check failed: {updater.error}</div>}
          </div>
          {updater.status === "available" ? (
            <button onClick={() => updater.setModal(true)} className="btn-accent flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
              <Download size={16} /> Update to {updater.update?.version}
            </button>
          ) : (
            <button onClick={() => updater.check(true)} className="btn-accent flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold">
              <RefreshCw size={16} className={updater.status === "checking" ? "animate-spin" : ""} /> Check for Updates
            </button>
          )}
        </div>
        <Row label="Check for updates on startup">
          <Toggle checked={s.autoUpdate} onChange={(v) => s.set("autoUpdate", v)} />
        </Row>
        <Row label="Data folder" hint={dataDir}>
          {isTauri && (
            <button onClick={async () => { const { revealItemInDir } = await import("@tauri-apps/plugin-opener"); revealItemInDir(dataDir + "/library.sqlite3"); }}
              className="btn-ghost rounded-lg px-3 py-1.5 text-xs">Show</button>
          )}
        </Row>
      </Section>
    </div>
  );
}
