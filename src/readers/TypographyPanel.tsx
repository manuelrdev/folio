import { AlignJustify, AlignLeft, BookOpen, Columns2, Rows3, Minus, Plus } from "lucide-react";
import { useSettings, type ReaderPrefs, type ReaderTheme } from "../store/settings";
import { FONTS, READER_THEMES } from "./themes";

export function TypographyPanel({ showLayout = true }: { showLayout?: boolean }) {
  const reader = useSettings((s) => s.reader);
  const set = useSettings((s) => s.set);
  const up = (patch: Partial<ReaderPrefs>) => set("reader", { ...reader, ...patch });
  const btn = "rounded-lg border border-current/15 px-2 py-1.5 text-xs hover:bg-black/5";
  return (
    <div className="space-y-5 p-5 text-sm">
      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider opacity-60">Theme</div>
        <div className="grid grid-cols-4 gap-2">
          {(Object.keys(READER_THEMES) as ReaderTheme[]).map((t) => (
            <button key={t} onClick={() => up({ theme: t })} title={READER_THEMES[t].label}
              className={`h-12 rounded-xl border-2 text-[11px] font-serif ${reader.theme === t ? "border-[var(--theme-accent)]" : "border-black/10"}`}
              style={{ background: READER_THEMES[t].bg, color: READER_THEMES[t].fg }}>Aa</button>
          ))}
        </div>
      </div>
      <div>
        <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider opacity-60">Font</div>
        <div className="grid grid-cols-3 gap-2">
          {Object.entries(FONTS).map(([k, f]) => (
            <button key={k} onClick={() => up({ font: k })} className={`${btn} ${reader.font === k ? "border-[var(--theme-accent)]! text-[var(--theme-accent)]" : ""}`} style={{ fontFamily: f.css }}>
              {f.label}
            </button>
          ))}
        </div>
      </div>
      <Stepper label="Size" value={`${reader.fontSize}px`} dec={() => up({ fontSize: Math.max(12, reader.fontSize - 1) })} inc={() => up({ fontSize: Math.min(36, reader.fontSize + 1) })} />
      <Stepper label="Line height" value={reader.lineHeight.toFixed(2)} dec={() => up({ lineHeight: Math.max(1.1, +(reader.lineHeight - 0.1).toFixed(2)) })} inc={() => up({ lineHeight: Math.min(2.4, +(reader.lineHeight + 0.1).toFixed(2)) })} />
      <Stepper label="Margins" value={`${reader.margin}px`} dec={() => up({ margin: Math.max(0, reader.margin - 8) })} inc={() => up({ margin: Math.min(160, reader.margin + 8) })} />
      <div className="flex items-center justify-between">
        <span className="opacity-70">Alignment</span>
        <div className="flex gap-1">
          <button onClick={() => up({ align: "left" })} className={`${btn} ${reader.align === "left" ? "text-[var(--theme-accent)]" : ""}`} aria-label="Left"><AlignLeft size={15} /></button>
          <button onClick={() => up({ align: "justify" })} className={`${btn} ${reader.align === "justify" ? "text-[var(--theme-accent)]" : ""}`} aria-label="Justify"><AlignJustify size={15} /></button>
        </div>
      </div>
      {showLayout && (
        <div className="flex items-center justify-between">
          <span className="opacity-70">Layout</span>
          <div className="flex gap-1">
            <button onClick={() => up({ layout: "spread" })} className={`${btn} ${reader.layout === "spread" ? "text-[var(--theme-accent)]" : ""}`} title="Two-page spread"><Columns2 size={15} /></button>
            <button onClick={() => up({ layout: "single" })} className={`${btn} ${reader.layout === "single" ? "text-[var(--theme-accent)]" : ""}`} title="Single page"><BookOpen size={15} /></button>
            <button onClick={() => up({ layout: "scroll" })} className={`${btn} ${reader.layout === "scroll" ? "text-[var(--theme-accent)]" : ""}`} title="Continuous scroll"><Rows3 size={15} /></button>
          </div>
        </div>
      )}
    </div>
  );
}

function Stepper({ label, value, dec, inc }: { label: string; value: string; dec: () => void; inc: () => void }) {
  return (
    <div className="flex items-center justify-between">
      <span className="opacity-70">{label}</span>
      <div className="flex items-center gap-2">
        <button onClick={dec} className="rounded-lg border border-current/15 p-1.5 hover:bg-black/5" aria-label={`Decrease ${label}`}><Minus size={13} /></button>
        <span className="w-12 text-center tabular-nums">{value}</span>
        <button onClick={inc} className="rounded-lg border border-current/15 p-1.5 hover:bg-black/5" aria-label={`Increase ${label}`}><Plus size={13} /></button>
      </div>
    </div>
  );
}
