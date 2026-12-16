import { Download, RefreshCw, Sparkles } from "lucide-react";
import { fmtBytes } from "../../lib/format";
import { useUpdater } from "../../store/updater";
import { Modal } from "../common/ui";

const INSTALL_SCRIPT = "https://raw.githubusercontent.com/manuelrdev/folio/main/scripts/install-linux.sh";

export function UpdateModal() {
  const { modalOpen, setModal, update, status, downloaded, total, install, error, current, managedBy } = useUpdater();
  const pct = total > 0 ? downloaded / total : 0;
  const busy = status === "downloading" || status === "ready";
  return (
    <Modal open={modalOpen} onClose={() => !busy && setModal(false)} width="max-w-md">
      <div className="flex items-start gap-4">
        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[color-mix(in_srgb,var(--theme-accent)_18%,transparent)] text-accent">
          <Sparkles size={22} />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold">Update available</h2>
          <p className="text-sm text-ink-soft">
            Folio <span className="font-semibold text-ink">{update?.version}</span> is ready — you have {current}.
          </p>
        </div>
      </div>
      {update?.body && (
        <div className="mt-5 max-h-56 overflow-y-auto whitespace-pre-wrap rounded-xl border border-line bg-black/20 p-4 text-[13px] leading-relaxed text-ink-soft">
          {update.body}
        </div>
      )}
      {busy && (
        <div className="mt-5">
          <div className="mb-1.5 flex justify-between text-xs text-ink-soft">
            <span>{status === "ready" ? "Installing…" : "Downloading…"}</span>
            <span>{total ? `${fmtBytes(downloaded)} / ${fmtBytes(total)}` : fmtBytes(downloaded)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-white/10">
            <div className="progress-fill h-full" style={{ width: `${(status === "ready" ? 1 : pct) * 100}%` }} />
          </div>
        </div>
      )}
      {status === "error" && error && <p className="mt-4 text-sm text-rose-400">{error}</p>}
      {managedBy === "pacman" && (
        <div className="mt-5 rounded-xl border border-line bg-black/20 p-4 text-[13px] text-ink-soft">
          Folio was installed with pacman. Update it the same way:
          <code className="selectable mt-2 block rounded-lg bg-black/40 px-3 py-2 font-mono text-[12px] text-ink">
            curl -fsSL {INSTALL_SCRIPT} | bash
          </code>
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <button disabled={busy} onClick={() => setModal(false)} className="btn-ghost rounded-xl px-4 py-2 text-sm disabled:opacity-40">
          {managedBy ? "Close" : "Later"}
        </button>
        {!managedBy && (
          <button disabled={busy} onClick={install} className="btn-accent flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold disabled:opacity-60">
            {busy ? <RefreshCw size={15} className="animate-spin" /> : <Download size={15} />}
            Install &amp; Restart
          </button>
        )}
      </div>
    </Modal>
  );
}
