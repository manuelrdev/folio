import { BookOpen, Dna, Flame, Gem, Quote, Shuffle, Target, Trophy, Activity } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { api } from "../../lib/api";
import { dayKey, fmtDuration } from "../../lib/format";
import { openBook } from "../../lib/open";
import { finishedInMonth, finishedInYear, readingDna, streaks } from "../../lib/stats";
import type { Book, Highlight } from "../../lib/types";
import { useLibrary } from "../../store/library";
import { useRouter } from "../../store/router";
import { useSettings, type WidgetId } from "../../store/settings";
import { Cover } from "../common/Cover";

function Shell({ icon, title, children, className = "w-[272px]", right }: { icon: ReactNode; title: string; children: ReactNode; className?: string; right?: ReactNode }) {
  return (
    <div className={`glass glass-lit flex h-[208px] shrink-0 flex-col rounded-2xl p-4 ${className}`}>
      <div className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.1em] text-ink-soft">
        <span className="text-accent">{icon}</span>
        <span className="flex-1">{title}</span>
        {right}
      </div>
      <div className="min-h-0 flex-1">{children}</div>
    </div>
  );
}

export function StreakWidget() {
  const stats = useLibrary((s) => s.stats);
  const { current, best, last7 } = useMemo(() => streaks(stats?.activity ?? []), [stats]);
  const days = ["M", "T", "W", "T", "F", "S", "S"];
  const today = new Date();
  return (
    <Shell icon={<Flame size={14} />} title="Reading Streak">
      <div className="flex items-end gap-3">
        <div className="relative">
          <Flame size={42} className={current > 0 ? "fill-orange-500/30 text-orange-400 drop-shadow-[0_0_12px_rgba(251,146,60,0.6)]" : "text-ink-faint"} />
        </div>
        <div>
          <div className="text-4xl font-bold tabular-nums leading-none">{current}</div>
          <div className="mt-1 text-xs text-ink-soft">day{current === 1 ? "" : "s"} · best {best}</div>
        </div>
      </div>
      <div className="mt-5 flex justify-between">
        {last7.map((on, i) => {
          const d = new Date(today);
          d.setDate(d.getDate() - (6 - i));
          return (
            <div key={i} className="flex flex-col items-center gap-1.5">
              <motion.div
                initial={{ scale: 0.4, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: i * 0.05 }}
                className={`h-6 w-6 rounded-full border ${on ? "border-transparent bg-accent shadow-[0_0_10px_color-mix(in_srgb,var(--theme-accent)_60%,transparent)]" : "border-line bg-white/[0.03]"} ${i === 6 ? "ring-1 ring-white/30 ring-offset-2 ring-offset-transparent" : ""}`}
              />
              <span className="text-[10px] text-ink-faint">{days[(d.getDay() + 6) % 7]}</span>
            </div>
          );
        })}
      </div>
    </Shell>
  );
}

export function CurrentlyReadingWidget() {
  const books = useLibrary((s) => s.books);
  const go = useRouter((s) => s.go);
  const reading = useMemo(
    () => books.filter((b) => b.status === "reading" || b.status === "rereading" || (b.progress > 0 && b.progress < 1))
      .sort((a, b) => (b.lastOpened ?? 0) - (a.lastOpened ?? 0)).slice(0, 3),
    [books],
  );
  return (
    <Shell icon={<BookOpen size={14} />} title="Currently Reading" className="w-[330px]">
      {reading.length === 0 ? (
        <div className="pt-6 text-sm text-ink-faint">Nothing in progress — pick something from your library.</div>
      ) : (
        <div className="flex gap-3">
          {reading.map((b) => (
            <button key={b.id} onClick={() => openBook(b)} onContextMenu={(e) => { e.preventDefault(); go({ name: "book", id: b.id }); }}
              className="group w-[86px] text-left" title={`Resume ${b.title}`}>
              <div className="overflow-hidden rounded-lg transition-transform duration-300 group-hover:scale-[1.04]">
                <Cover book={b} rounded="rounded-lg" />
              </div>
              <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10">
                <div className="progress-fill h-full" style={{ width: `${b.progress * 100}%` }} />
              </div>
              <div className="mt-1 text-[10px] tabular-nums text-ink-faint">{Math.round(b.progress * 100)}%</div>
            </button>
          ))}
        </div>
      )}
    </Shell>
  );
}

export function GoalWidget() {
  const stats = useLibrary((s) => s.stats);
  const goal = useSettings((s) => s.yearlyGoal);
  const done = finishedInYear(stats);
  const pct = Math.min(1, done / Math.max(1, goal));
  const R = 46;
  const C = 2 * Math.PI * R;
  return (
    <Shell icon={<Target size={14} />} title={`${new Date().getFullYear()} Goal`} className="w-[232px]">
      <div className="flex h-full items-center justify-center pb-2">
        <div className="relative">
          <svg width="118" height="118" viewBox="0 0 118 118" className="-rotate-90">
            <circle cx="59" cy="59" r={R} stroke="rgba(255,255,255,0.08)" strokeWidth="10" fill="none" />
            <motion.circle
              cx="59" cy="59" r={R} stroke="var(--theme-accent)" strokeWidth="10" fill="none" strokeLinecap="round"
              strokeDasharray={C}
              initial={{ strokeDashoffset: C }}
              animate={{ strokeDashoffset: C * (1 - pct) }}
              transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
              style={{ filter: "drop-shadow(0 0 6px color-mix(in srgb, var(--theme-accent) 60%, transparent))" }}
            />
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center">
            <span className="text-2xl font-bold tabular-nums">{done}<span className="text-base text-ink-faint">/{goal}</span></span>
            <span className="text-[10px] uppercase tracking-wider text-ink-faint">books</span>
          </div>
        </div>
      </div>
    </Shell>
  );
}

export function DnaWidget() {
  const books = useLibrary((s) => s.books);
  const stats = useLibrary((s) => s.stats);
  const { archetype, traits } = useMemo(() => readingDna(books, stats), [books, stats]);
  return (
    <Shell icon={<Dna size={14} />} title="Reading DNA" className="w-[300px]">
      <div className="mb-3 font-serif text-[17px] italic leading-tight text-ink">{archetype}</div>
      <div className="space-y-[7px]">
        {traits.map((t, i) => (
          <div key={t.key} className="flex items-center gap-2" title={t.hint}>
            <span className="w-14 text-[11px] text-ink-soft">{t.label}</span>
            <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.07]">
              <motion.div
                className="h-full rounded-full"
                style={{ background: `linear-gradient(90deg, ${t.color}99, ${t.color})` }}
                initial={{ width: 0 }}
                animate={{ width: `${Math.max(0.06, t.value) * 100}%` }}
                transition={{ duration: 1, delay: 0.1 + i * 0.08, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </div>
        ))}
      </div>
    </Shell>
  );
}

export function ChallengeWidget() {
  const stats = useLibrary((s) => s.stats);
  const goal = useSettings((s) => s.monthlyGoal);
  const done = finishedInMonth(stats);
  const complete = done >= goal;
  const month = new Date().toLocaleDateString(undefined, { month: "long" });
  return (
    <Shell icon={<Trophy size={14} />} title="Monthly Challenge" className="w-[250px]">
      <div className="text-sm text-ink-soft">Finish {goal} book{goal === 1 ? "" : "s"} in {month}</div>
      <div className="mt-4 flex items-end justify-between">
        <span className="text-3xl font-bold tabular-nums">{done}<span className="text-lg text-ink-faint">/{goal}</span></span>
        {complete && (
          <motion.span initial={{ scale: 0, rotate: -20 }} animate={{ scale: 1, rotate: 0 }}
            className="flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-300">
            <Trophy size={12} /> Completed
          </motion.span>
        )}
      </div>
      <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10">
        <div className="progress-fill h-full rounded-full" style={{ width: `${Math.min(1, done / Math.max(1, goal)) * 100}%` }} />
      </div>
      <div className="mt-2 text-[11px] text-ink-faint">
        {complete ? "Challenge complete — keep the momentum!" : `${goal - done} to go · ${new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate() - new Date().getDate()} days left`}
      </div>
    </Shell>
  );
}

export function HighlightWidget() {
  const [items, setItems] = useState<Highlight[]>([]);
  const go = useRouter((s) => s.go);
  useEffect(() => {
    api.listHighlights().then(setItems).catch(() => {});
  }, []);
  const doy = Math.floor((Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000);
  const h = items.length ? items[doy % items.length] : null;
  return (
    <Shell icon={<Quote size={14} />} title="Daily Highlight" className="w-[340px]">
      {h ? (
        <button onClick={() => go({ name: "book", id: h.bookId, tab: "highlights" })} className="flex h-full flex-col text-left">
          <p className="line-clamp-4 font-serif text-[15.5px] italic leading-snug text-ink">“{h.text}”</p>
          <span className="mt-auto pt-2 text-xs text-ink-faint">— {h.bookTitle}</span>
        </button>
      ) : (
        <div className="flex h-full flex-col">
          <p className="font-serif text-[15px] italic leading-snug text-ink-soft">“A reader lives a thousand lives before he dies.”</p>
          <span className="mt-auto text-xs text-ink-faint">Highlight passages while reading to see them here.</span>
        </div>
      )}
    </Shell>
  );
}

export function GemsWidget() {
  const books = useLibrary((s) => s.books);
  const go = useRouter((s) => s.go);
  const pool = useMemo(() => {
    const old = books.filter((b) => b.progress === 0 && Date.now() - b.dateAdded > 30 * 86400000);
    return old.length ? old : books.filter((b) => b.progress === 0);
  }, [books]);
  const [seed, setSeed] = useState(() => Math.floor(Math.random() * 1000));
  const gem: Book | undefined = pool.length ? pool[seed % pool.length] : undefined;
  return (
    <Shell icon={<Gem size={14} />} title="Forgotten Gems" className="w-[300px]"
      right={pool.length > 1 ? <button onClick={() => setSeed((s) => s + 1 + Math.floor(Math.random() * 7))} className="rounded p-1 text-ink-faint hover:bg-white/10 hover:text-ink" aria-label="Shuffle"><Shuffle size={13} /></button> : null}>
      {gem ? (
        <div className="flex gap-3">
          <button onClick={() => go({ name: "book", id: gem.id })} className="w-[84px] shrink-0"><Cover book={gem} /></button>
          <div className="flex min-w-0 flex-col">
            <div className="line-clamp-2 text-sm font-semibold">{gem.title}</div>
            <div className="truncate text-xs text-ink-faint">{gem.authors.join(", ")}</div>
            <div className="mt-1 text-[11px] text-ink-faint">Added {Math.round((Date.now() - gem.dateAdded) / 86400000)} days ago</div>
            <button onClick={() => openBook(gem)} className="btn-accent mt-auto w-fit rounded-lg px-3 py-1.5 text-xs font-semibold">Open</button>
          </div>
        </div>
      ) : (
        <div className="pt-6 text-sm text-ink-faint">No unread books waiting. Impressive.</div>
      )}
    </Shell>
  );
}

export function RhythmWidget() {
  const stats = useLibrary((s) => s.stats);
  const [mode, setMode] = useState<"daily" | "weekly">("daily");
  const bars = useMemo(() => {
    const map = new Map((stats?.activity ?? []).map((a) => [a.day, a.seconds]));
    const today = new Date();
    if (mode === "daily") {
      return Array.from({ length: 7 }, (_, i) => {
        const d = new Date(today);
        d.setDate(d.getDate() - (6 - i));
        return { label: d.toLocaleDateString(undefined, { weekday: "narrow" }), v: map.get(dayKey(d)) ?? 0 };
      });
    }
    return Array.from({ length: 8 }, (_, w) => {
      let v = 0;
      for (let k = 0; k < 7; k++) {
        const d = new Date(today);
        d.setDate(d.getDate() - ((7 - w) * 7 + (6 - k)));
        v += map.get(dayKey(d)) ?? 0;
      }
      return { label: `W${w + 1}`, v };
    });
  }, [stats, mode]);
  const max = Math.max(1, ...bars.map((b) => b.v));
  const total = bars.reduce((a, b) => a + b.v, 0);
  return (
    <Shell icon={<Activity size={14} />} title="Reading Rhythm" className="w-[290px]"
      right={
        <div className="flex rounded-md bg-white/5 p-0.5 text-[10px] normal-case tracking-normal">
          {(["daily", "weekly"] as const).map((m) => (
            <button key={m} onClick={() => setMode(m)} className={`rounded px-1.5 py-0.5 ${mode === m ? "bg-white/10 text-ink" : "text-ink-faint"}`}>{m}</button>
          ))}
        </div>
      }>
      <div className="text-xs text-ink-soft">{fmtDuration(total)} {mode === "daily" ? "this week" : "in 8 weeks"}</div>
      <div className="mt-3 flex h-[104px] items-end gap-2">
        {bars.map((b, i) => (
          <div key={i} className="flex flex-1 flex-col items-center gap-1" title={fmtDuration(b.v)}>
            <div className="flex w-full flex-1 items-end">
              <motion.div
                className="w-full rounded-md"
                style={{ background: b.v ? "linear-gradient(180deg, var(--theme-accent), color-mix(in srgb, var(--theme-accent) 35%, transparent))" : "rgba(255,255,255,0.06)" }}
                initial={{ height: 0 }}
                animate={{ height: `${Math.max(4, (b.v / max) * 100)}%` }}
                transition={{ duration: 0.8, delay: i * 0.04, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
            <span className="text-[10px] text-ink-faint">{b.label}</span>
          </div>
        ))}
      </div>
    </Shell>
  );
}

export const WIDGET_COMPONENTS: Record<WidgetId, { label: string; C: () => ReactNode }> = {
  streak: { label: "Reading Streak", C: StreakWidget },
  current: { label: "Currently Reading", C: CurrentlyReadingWidget },
  goal: { label: "Yearly Reading Goal", C: GoalWidget },
  dna: { label: "Reading DNA", C: DnaWidget },
  challenge: { label: "Monthly Challenge", C: ChallengeWidget },
  highlight: { label: "Daily Highlight", C: HighlightWidget },
  gems: { label: "Forgotten Gems", C: GemsWidget },
  rhythm: { label: "Reading Rhythm", C: RhythmWidget },
};
