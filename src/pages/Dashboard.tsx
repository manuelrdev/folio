import { ArrowDown, ArrowUp, FolderPlus, SlidersHorizontal } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { Carousel } from "../components/common/Carousel";
import { RemoteBooks } from "../components/common/RemoteBooks";
import { Modal, Toggle } from "../components/common/ui";
import { WIDGET_COMPONENTS } from "../components/widgets/Widgets";
import { useT } from "../lib/i18n";
import { addFolderViaDialog } from "../lib/folders";
import { useLibrary } from "../store/library";
import { useSettings, type WidgetId } from "../store/settings";

export function Dashboard() {
  const t = useT();
  const books = useLibrary((s) => s.books);
  const loaded = useLibrary((s) => s.loaded);
  const userName = useSettings((s) => s.userName);
  const widgets = useSettings((s) => s.widgets);
  const hidden = useSettings((s) => s.hiddenWidgets);
  const [customize, setCustomize] = useState(false);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? t("goodMorning") : hour < 18 ? t("goodAfternoon") : t("goodEvening");

  const { recent, discover, continueReading } = useMemo(() => {
    const recent = [...books].sort((a, b) => b.dateAdded - a.dateAdded).slice(0, 40);
    const continueReading = books
      .filter((b) => b.progress > 0 && b.progress < 1)
      .sort((a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0))
      .slice(0, 40);
    // stable "random" order for this day
    const seed = new Date().toDateString();
    const h = (n: number) => {
      let x = n * 2654435761;
      for (const c of seed) x = (x ^ c.charCodeAt(0)) * 16777619;
      return x >>> 0;
    };
    const discover = books.filter((b) => b.progress === 0).sort((a, b) => h(a.id) - h(b.id)).slice(0, 40);
    return { recent, discover, continueReading };
  }, [books]);

  return (
    <div className="px-10 pb-16">
      <header className="flex items-end justify-between pb-8 pt-12">
        <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
          <div className="text-[13px] font-medium uppercase tracking-[0.18em] text-ink-soft">
            {new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" })}
          </div>
          <h1 className="mt-1 text-[40px] font-semibold tracking-tight" style={{ textShadow: "0 2px 30px rgba(0,0,0,0.5)" }}>
            {greeting}, <span className="text-accent">{userName}</span>
          </h1>
        </motion.div>
        <button onClick={() => setCustomize(true)} className="glass flex items-center gap-2 rounded-xl px-3.5 py-2 text-[13px] text-ink-soft hover:text-ink">
          <SlidersHorizontal size={15} /> {t("customize")}
        </button>
      </header>

      <div className="no-scrollbar -mx-10 mb-10 flex gap-4 overflow-x-auto px-10 pb-2">
        {widgets.filter((w) => !hidden.includes(w)).map((w, i) => {
          const { C } = WIDGET_COMPONENTS[w];
          return (
            <motion.div key={w} initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.05 * i, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
              <C />
            </motion.div>
          );
        })}
      </div>

      {loaded && books.length === 0 && <RemoteBooks />}
      {loaded && books.length === 0 ? (
        <div className="glass mx-auto mt-6 flex max-w-xl flex-col items-center rounded-3xl p-10 text-center">
          <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[color-mix(in_srgb,var(--theme-accent)_18%,transparent)] text-accent">
            <FolderPlus size={26} />
          </div>
          <h2 className="text-xl font-semibold">Build your library</h2>
          <p className="mt-2 text-sm text-ink-soft">
            Point Folio at the folders where you keep EPUBs, PDFs, comics and audiobooks. Everything stays on your computer —
            new files are picked up automatically.
          </p>
          <button onClick={addFolderViaDialog} className="btn-accent mt-6 rounded-xl px-5 py-2.5 text-sm font-semibold">Add a library folder</button>
        </div>
      ) : (
        <>
          <Carousel title={t("continueReading")} books={continueReading} />
          <RemoteBooks />
          <Carousel title={t("recentlyAdded")} books={recent} />
          <Carousel title={t("discover")} books={discover} />
        </>
      )}

      <CustomizeModal open={customize} onClose={() => setCustomize(false)} />
    </div>
  );
}

function CustomizeModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const s = useSettings();
  const move = (i: number, d: number) => {
    const w = [...s.widgets];
    const j = i + d;
    if (j < 0 || j >= w.length) return;
    [w[i], w[j]] = [w[j], w[i]];
    s.set("widgets", w);
  };
  const toggle = (id: WidgetId, on: boolean) =>
    s.set("hiddenWidgets", on ? s.hiddenWidgets.filter((x) => x !== id) : [...s.hiddenWidgets, id]);
  return (
    <Modal open={open} onClose={onClose} title="Customize Dashboard" width="max-w-md">
      <label className="mb-1 block text-xs text-ink-soft">Your name</label>
      <input value={s.userName} onChange={(e) => s.set("userName", e.target.value)}
        className="mb-4 w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none" />
      <div className="mb-4 grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-xs text-ink-soft">Yearly goal (books)</label>
          <input type="number" min={1} value={s.yearlyGoal} onChange={(e) => s.set("yearlyGoal", Math.max(1, +e.target.value || 1))}
            className="w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none" />
        </div>
        <div>
          <label className="mb-1 block text-xs text-ink-soft">Monthly challenge</label>
          <input type="number" min={1} value={s.monthlyGoal} onChange={(e) => s.set("monthlyGoal", Math.max(1, +e.target.value || 1))}
            className="w-full rounded-lg border border-line bg-black/25 px-3 py-2 text-sm outline-none" />
        </div>
      </div>
      <div className="text-xs font-semibold uppercase tracking-wider text-ink-faint">Widgets</div>
      <div className="mt-2 space-y-1">
        {s.widgets.map((w, i) => (
          <div key={w} className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5">
            <Toggle checked={!s.hiddenWidgets.includes(w)} onChange={(v) => toggle(w, v)} label={WIDGET_COMPONENTS[w].label} />
            <span className="flex-1 text-sm">{WIDGET_COMPONENTS[w].label}</span>
            <button onClick={() => move(i, -1)} className="rounded p-1 text-ink-faint hover:bg-white/10" aria-label="Move up"><ArrowUp size={14} /></button>
            <button onClick={() => move(i, 1)} className="rounded p-1 text-ink-faint hover:bg-white/10" aria-label="Move down"><ArrowDown size={14} /></button>
          </div>
        ))}
      </div>
      <div className="mt-5 flex justify-end">
        <button onClick={onClose} className="btn-accent rounded-xl px-4 py-2 text-sm font-semibold">Done</button>
      </div>
    </Modal>
  );
}
