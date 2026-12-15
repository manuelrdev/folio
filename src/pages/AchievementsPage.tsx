import { Lock } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Icon } from "../components/common/Icon";
import { api } from "../lib/api";
import { achievements } from "../lib/stats";
import { useLibrary } from "../store/library";

export function AchievementsPage() {
  const books = useLibrary((s) => s.books);
  const stats = useLibrary((s) => s.stats);
  const [hl, setHl] = useState(0);
  useEffect(() => {
    api.listHighlights().then((h) => setHl(h.length));
  }, []);
  const list = useMemo(() => achievements(books, stats, hl), [books, stats, hl]);
  const unlocked = list.filter((a) => a.unlocked).length;
  return (
    <div className="px-10 pb-16 pt-12">
      <h1 className="text-[28px] font-semibold tracking-tight">Achievements</h1>
      <p className="mb-6 text-sm text-ink-soft">{unlocked} of {list.length} unlocked</p>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-4">
        {list.map((a, i) => (
          <motion.div
            key={a.id}
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: i * 0.03 }}
            className={`glass rounded-2xl p-5 ${a.unlocked ? "glass-lit" : "opacity-75"}`}
          >
            <div className={`mb-3 flex h-12 w-12 items-center justify-center rounded-2xl ${a.unlocked ? "bg-[color-mix(in_srgb,var(--theme-accent)_20%,transparent)] text-accent shadow-[0_0_24px_-6px_var(--theme-accent)]" : "bg-white/5 text-ink-faint"}`}>
              {a.unlocked ? <Icon name={a.icon} size={22} /> : <Lock size={20} />}
            </div>
            <div className="font-semibold">{a.title}</div>
            <div className="mt-0.5 text-xs text-ink-soft">{a.description}</div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
              <div className="progress-fill h-full rounded-full" style={{ width: `${a.progress * 100}%` }} />
            </div>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
