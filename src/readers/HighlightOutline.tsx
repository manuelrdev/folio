import { Search, StickyNote, X } from "lucide-react";
import { motion } from "motion/react";
import { useMemo, useState } from "react";
import { groupHighlights, HL_LABEL, HL_ORDER, hlColor } from "../lib/highlights";
import { relTime } from "../lib/format";
import type { Highlight } from "../lib/types";

interface Props {
  highlights: Highlight[];
  onJump: (h: Highlight) => void;
  onClose?: () => void;
  /** inside a reader (themed) vs. on the Book Detail page */
  variant?: "reader" | "page";
  fg?: string;
  bg?: string;
}

/** Highlights & Notes outline: grouped by page / chapter, filterable by colour, searchable. */
export function HighlightOutline({ highlights, onJump, onClose, variant = "reader", fg, bg }: Props) {
  const [q, setQ] = useState("");
  const [colors, setColors] = useState<string[]>([]);
  const [notesOnly, setNotesOnly] = useState(false);

  const present = useMemo(() => HL_ORDER.filter((c) => highlights.some((h) => (h.color === "teal" ? "green" : h.color) === c)), [highlights]);
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return highlights.filter((h) => {
      const c = h.color === "teal" ? "green" : h.color;
      if (colors.length && !colors.includes(c)) return false;
      if (notesOnly && !h.note) return false;
      if (needle && !h.text.toLowerCase().includes(needle) && !(h.note ?? "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [highlights, q, colors, notesOnly]);
  const groups = useMemo(() => groupHighlights(filtered), [filtered]);
  const toggle = (c: string) => setColors((cs) => (cs.includes(c) ? cs.filter((x) => x !== c) : [...cs, c]));
  const page = variant === "page";

  return (
    <div className="flex h-full min-h-0 flex-col" style={{ color: fg, background: bg }}>
      {!page && (
        <div className="flex items-center justify-between border-b border-current/10 px-4 py-3">
          <div className="text-sm font-semibold">Highlights &amp; Notes <span className="font-normal opacity-50">· {highlights.length}</span></div>
          {onClose && <button onClick={onClose} className="rounded-md p-1 opacity-60 hover:opacity-100" aria-label="Close outline"><X size={15} /></button>}
        </div>
      )}
      <div className={`space-y-2 ${page ? "pb-3" : "border-b border-current/10 p-3"}`}>
        <label className={`flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-[13px] ${page ? "border-white/10 bg-white/[0.04]" : "border-current/15"}`}>
          <Search size={14} className="opacity-50" />
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}
            placeholder="Search quotes and notes…" className="min-w-0 flex-1 bg-transparent outline-none placeholder:opacity-50" />
        </label>
        <div className="flex flex-wrap items-center gap-1.5">
          {present.map((c) => (
            <button key={c} onClick={() => toggle(c)} title={HL_LABEL[c]} aria-label={`Filter ${HL_LABEL[c]}`}
              className={`h-5 w-5 rounded-full transition-all ${colors.includes(c) ? "ring-2 ring-current ring-offset-1 ring-offset-transparent" : colors.length ? "opacity-35" : ""}`}
              style={{ background: hlColor(c) }} />
          ))}
          <button onClick={() => setNotesOnly(!notesOnly)}
            className={`ml-auto flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] transition-colors ${notesOnly ? "bg-current/15 opacity-100" : "opacity-60 hover:opacity-100"}`}>
            <StickyNote size={12} /> With notes
          </button>
        </div>
      </div>
      <div className={`min-h-0 flex-1 overflow-y-auto ${page ? "" : "p-2"}`}>
        {highlights.length === 0 && <div className="p-4 text-sm opacity-60">Select text to highlight it. Highlights and notes appear here in reading order.</div>}
        {highlights.length > 0 && filtered.length === 0 && <div className="p-4 text-sm opacity-60">Nothing matches these filters.</div>}
        {groups.map((g, gi) => (
          <div key={g.label + gi} className="mb-2">
            <div className={`sticky top-0 z-[1] px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider opacity-55 ${page ? "bg-transparent" : ""}`}
              style={page ? undefined : { background: bg }}>{g.label}</div>
            {g.items.map((h) => (
              <motion.button
                key={h.id}
                layout="position"
                onClick={() => onJump(h)}
                className={`group flex w-full gap-2.5 rounded-xl px-3 py-2.5 text-left transition-colors ${page ? "hover:bg-white/[0.05]" : "hover:bg-current/[0.06]"}`}
              >
                <span className="mt-0.5 w-1 shrink-0 self-stretch rounded-full" style={{ background: hlColor(h.color) }} />
                <span className="min-w-0 flex-1">
                  <span className={`line-clamp-4 font-serif leading-snug ${page ? "text-[15px] text-ink" : "text-[13.5px]"}`}>“{h.text.trim()}”</span>
                  {h.note && (
                    <span className={`mt-1.5 flex gap-1.5 rounded-lg px-2 py-1.5 text-[12.5px] leading-snug ${page ? "bg-white/[0.05] text-ink-soft" : "bg-current/[0.07]"}`}>
                      <StickyNote size={12} className="mt-0.5 shrink-0 opacity-60" />
                      <span className="whitespace-pre-wrap">{h.note}</span>
                    </span>
                  )}
                  <span className="mt-1 block text-[10.5px] opacity-45">{relTime(h.updated || h.created)}</span>
                </span>
              </motion.button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
