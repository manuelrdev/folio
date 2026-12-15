import { Clock } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Cover } from "../components/common/Cover";
import { Card, Empty } from "../components/common/ui";
import { api } from "../lib/api";
import { fmtDuration, pct } from "../lib/format";
import type { Session } from "../lib/types";
import { useLibrary } from "../store/library";
import { useRouter } from "../store/router";

export function HistoryPage() {
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const byId = useLibrary((s) => s.byId);
  const go = useRouter((s) => s.go);
  useEffect(() => {
    api.getHistory(500).then(setSessions);
  }, []);
  const groups = useMemo(() => {
    const m = new Map<string, Session[]>();
    for (const s of sessions ?? []) {
      const k = new Date(s.started).toLocaleDateString(undefined, { weekday: "long", year: "numeric", month: "long", day: "numeric" });
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(s);
    }
    return [...m.entries()];
  }, [sessions]);

  return (
    <div className="px-10 pb-16 pt-12">
      <h1 className="mb-6 text-[28px] font-semibold tracking-tight">History</h1>
      {sessions && !sessions.length && <Empty icon={<Clock size={24} />} title="No reading history yet">Sessions appear here as you read and listen.</Empty>}
      <div className="space-y-8">
        {groups.map(([day, list]) => (
          <div key={day}>
            <div className="mb-3 flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-ink-soft">{day}</h2>
              <span className="text-xs text-ink-faint">{fmtDuration(list.reduce((a, s) => a + s.seconds, 0))}</span>
            </div>
            <Card className="divide-y divide-line">
              {list.map((s) => {
                const b = byId.get(s.bookId);
                return (
                  <button key={s.id} onClick={() => go({ name: "book", id: s.bookId })} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-white/[0.03]">
                    <div className="w-9 shrink-0">{b ? <Cover book={b} rounded="rounded" /> : <div className="aspect-[2/3] rounded bg-white/5" />}</div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{s.title ?? b?.title}</div>
                      <div className="text-xs text-ink-faint">{new Date(s.started).toLocaleTimeString(undefined, { timeStyle: "short" })} · {pct(s.startProgress)} → {pct(s.endProgress)}</div>
                    </div>
                    <span className="text-sm tabular-nums text-ink-soft">{fmtDuration(s.seconds, true)}</span>
                  </button>
                );
              })}
            </Card>
          </div>
        ))}
      </div>
    </div>
  );
}
