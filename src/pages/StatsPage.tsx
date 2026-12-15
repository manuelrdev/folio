import { BookCheck, Clock, Flame, Timer, Trophy, Activity } from "lucide-react";
import { motion } from "motion/react";
import { useEffect, useMemo, type ReactNode } from "react";
import { Card } from "../components/common/ui";
import { dayKey, fmtDuration } from "../lib/format";
import { finishedInYear, readingDna, streaks } from "../lib/stats";
import { useLibrary } from "../store/library";

export function StatsPage() {
  const stats = useLibrary((s) => s.stats);
  const books = useLibrary((s) => s.books);
  const refresh = useLibrary((s) => s.refreshStats);
  useEffect(() => {
    refresh();
  }, [refresh]);
  const st = useMemo(() => streaks(stats?.activity ?? []), [stats]);
  const dna = useMemo(() => readingDna(books, stats), [books, stats]);

  const heat = useMemo(() => {
    const map = new Map((stats?.activity ?? []).map((a) => [a.day, a.seconds]));
    const weeks = 26;
    const end = new Date();
    const start = new Date(end);
    start.setDate(start.getDate() - (weeks * 7 - 1) - ((end.getDay() + 6) % 7));
    const cols: { day: string; v: number; future: boolean }[][] = [];
    const d = new Date(start);
    for (let w = 0; w <= weeks; w++) {
      const col = [];
      for (let k = 0; k < 7; k++) {
        const key = dayKey(d);
        col.push({ day: key, v: map.get(key) ?? 0, future: d > end });
        d.setDate(d.getDate() + 1);
      }
      cols.push(col);
    }
    return cols;
  }, [stats]);
  const heatMax = Math.max(1, ...heat.flat().map((c) => c.v));

  const monthly = useMemo(() => {
    const y = new Date().getFullYear();
    const arr = Array(12).fill(0);
    for (const [, t] of stats?.finished ?? []) {
      const d = new Date(t);
      if (d.getFullYear() === y) arr[d.getMonth()]++;
    }
    return arr;
  }, [stats]);
  const monthMax = Math.max(1, ...monthly);

  const genres = useMemo(() => {
    const m = new Map<string, number>();
    for (const b of books.filter((x) => x.progress > 0)) for (const g of b.genres) m.set(g, (m.get(g) ?? 0) + 1);
    return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);
  }, [books]);
  const genreMax = Math.max(1, ...genres.map((g) => g[1]));
  const hourly = stats?.hourly ?? Array(24).fill(0);
  const hourMax = Math.max(1, ...hourly);

  return (
    <div className="px-10 pb-16 pt-12">
      <h1 className="mb-6 text-[28px] font-semibold tracking-tight">Statistics</h1>
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-3 2xl:grid-cols-6">
        <Tile icon={<Clock size={16} />} label="Time read" value={fmtDuration(stats?.totalSeconds ?? 0, true)} />
        <Tile icon={<Activity size={16} />} label="Sessions" value={String(stats?.totalSessions ?? 0)} />
        <Tile icon={<Timer size={16} />} label="Avg. session" value={fmtDuration(stats?.avgSession ?? 0, true)} />
        <Tile icon={<BookCheck size={16} />} label={`Finished ${new Date().getFullYear()}`} value={String(finishedInYear(stats))} />
        <Tile icon={<Flame size={16} />} label="Current streak" value={`${st.current} d`} />
        <Tile icon={<Trophy size={16} />} label="Best streak" value={`${st.best} d`} />
      </div>

      <Card className="mb-6 p-6" lit>
        <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Activity · last 6 months</h3>
        <div className="flex gap-[3px] overflow-x-auto">
          {heat.map((col, i) => (
            <div key={i} className="flex flex-col gap-[3px]">
              {col.map((c) => (
                <div
                  key={c.day}
                  title={`${c.day}: ${fmtDuration(c.v)}`}
                  className="h-3.5 w-3.5 rounded-[3px]"
                  style={{
                    background: c.future ? "transparent" : c.v
                      ? `color-mix(in srgb, var(--theme-accent) ${20 + (c.v / heatMax) * 80}%, transparent)`
                      : "rgba(255,255,255,0.05)",
                  }}
                />
              ))}
            </div>
          ))}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-6">
          <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Books finished by month</h3>
          <Bars values={monthly} max={monthMax} labels={["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"]} fmt={(v) => `${v} book${v === 1 ? "" : "s"}`} />
        </Card>
        <Card className="p-6">
          <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Time of day</h3>
          <Bars values={hourly} max={hourMax} labels={hourly.map((_, h) => (h % 6 === 0 ? `${h}h` : ""))} fmt={(v) => fmtDuration(v)} />
        </Card>
        <Card className="p-6">
          <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Top genres</h3>
          <div className="space-y-2.5">
            {genres.length === 0 && <div className="text-sm text-ink-faint">Start reading to see your genre mix.</div>}
            {genres.map(([g, n], i) => (
              <div key={g} className="flex items-center gap-3 text-sm">
                <span className="w-36 truncate text-ink-soft">{g}</span>
                <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div className="h-full rounded-full bg-accent" initial={{ width: 0 }} animate={{ width: `${(n / genreMax) * 100}%` }} transition={{ delay: i * 0.05, duration: 0.8 }} />
                </div>
                <span className="w-6 text-right tabular-nums text-ink-faint">{n}</span>
              </div>
            ))}
          </div>
        </Card>
        <Card className="p-6">
          <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-[0.1em] text-ink-soft">Reading DNA</h3>
          <div className="mb-4 font-serif text-xl italic">{dna.archetype}</div>
          <div className="space-y-3">
            {dna.traits.map((t) => (
              <div key={t.key}>
                <div className="mb-1 flex justify-between text-xs"><span className="text-ink-soft">{t.label}</span><span className="text-ink-faint">{t.hint}</span></div>
                <div className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                  <motion.div className="h-full rounded-full" style={{ background: t.color }} initial={{ width: 0 }} animate={{ width: `${Math.max(0.05, t.value) * 100}%` }} transition={{ duration: 0.9 }} />
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}

function Tile({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <Card className="p-4" lit>
      <div className="flex items-center gap-2 text-xs text-ink-faint"><span className="text-accent">{icon}</span>{label}</div>
      <div className="mt-2 text-2xl font-semibold tabular-nums">{value}</div>
    </Card>
  );
}

function Bars({ values, max, labels, fmt }: { values: number[]; max: number; labels: string[]; fmt: (v: number) => string }) {
  return (
    <div className="flex h-40 items-end gap-1.5">
      {values.map((v, i) => (
        <div key={i} className="flex h-full flex-1 flex-col items-center gap-1" title={fmt(v)}>
          <div className="flex w-full flex-1 items-end">
            <motion.div
              className="w-full rounded-t-md"
              style={{ background: v ? "linear-gradient(180deg, var(--theme-accent), color-mix(in srgb, var(--theme-accent) 30%, transparent))" : "rgba(255,255,255,0.05)" }}
              initial={{ height: 0 }}
              animate={{ height: `${Math.max(3, (v / max) * 100)}%` }}
              transition={{ duration: 0.8, delay: i * 0.02, ease: [0.22, 1, 0.36, 1] }}
            />
          </div>
          <span className="h-3 text-[10px] text-ink-faint">{labels[i]}</span>
        </div>
      ))}
    </div>
  );
}
