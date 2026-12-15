import { Check, Copy, MessageSquarePlus, StickyNote, Trash2, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { HL_COLORS, HL_LABEL, HL_ORDER } from "../lib/highlights";

export interface PopoverTarget {
  /** viewport coords of the selection / highlight (top centre and bottom) */
  x: number;
  top: number;
  bottom: number;
  text: string;
  /** set when editing an existing highlight */
  id?: number;
  color?: string;
  note?: string | null;
}

interface Props {
  target: PopoverTarget;
  onPick: (color: string, note?: string | null) => void;
  onNote?: (note: string | null) => void;
  onDelete?: () => void;
  onClose: () => void;
}

/** Compact floating toolbar shown above a selection (new) or a clicked highlight (edit). */
export function HighlightPopover({ target, onPick, onNote, onDelete, onClose }: Props) {
  const editing = target.id != null;
  const [noteOpen, setNoteOpen] = useState(editing && !!target.note);
  const [note, setNote] = useState(target.note ?? "");
  const [copied, setCopied] = useState(false);
  const [color, setColor] = useState(target.color ?? "yellow");
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: target.x, top: target.top - 10, below: false });

  // keep the popover inside the window; flip below the selection when there's no room above
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const left = Math.min(Math.max(target.x, w / 2 + 8), window.innerWidth - w / 2 - 8);
    const below = target.top - h - 14 < 56;
    setPos({ left, top: below ? target.bottom + 10 : target.top - 10, below });
  }, [target.x, target.top, target.bottom, noteOpen]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), onClose());
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [onClose]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(target.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    } catch { /* clipboard unavailable */ }
  };

  const saveNote = () => {
    const v = note.trim() || null;
    if (editing) onNote?.(v);
    else onPick(color, v);
    if (!editing) onClose();
  };

  return (
    <div
      ref={box}
      data-hl-popover
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      className="fixed z-[80] w-max max-w-[340px] -translate-x-1/2 rounded-2xl border border-white/10 bg-[#141a24]/95 p-1.5 text-white shadow-[0_18px_50px_-12px_rgba(0,0,0,0.7)] backdrop-blur-xl"
      style={{ left: pos.left, top: pos.top, transform: `translate(-50%, ${pos.below ? "0" : "-100%"})` }}
    >
      <div className="flex items-center gap-1">
        {HL_ORDER.map((k) => (
          <button
            key={k}
            onClick={() => {
              setColor(k);
              onPick(k, editing ? undefined : note.trim() || null);
              if (!editing && !noteOpen) onClose();
            }}
            className="relative grid h-7 w-7 place-items-center rounded-full transition-transform hover:scale-110"
            aria-label={`${HL_LABEL[k]} highlight`}
            title={HL_LABEL[k]}
          >
            <span className="h-5 w-5 rounded-full ring-1 ring-black/20" style={{ background: HL_COLORS[k] }} />
            {editing && color === k && <Check size={12} className="absolute text-black/70" strokeWidth={3} />}
          </button>
        ))}
        <span className="mx-0.5 h-5 w-px bg-white/15" />
        <IconBtn label={editing ? (target.note ? "Edit note" : "Add note") : "Add note"} onClick={() => setNoteOpen((v) => !v)} active={noteOpen}>
          {editing && target.note ? <StickyNote size={15} /> : <MessageSquarePlus size={15} />}
        </IconBtn>
        <IconBtn label={copied ? "Copied" : "Copy"} onClick={copy}>{copied ? <Check size={15} /> : <Copy size={15} />}</IconBtn>
        {editing && onDelete && (
          <IconBtn label="Delete highlight" onClick={onDelete} danger><Trash2 size={15} /></IconBtn>
        )}
        <IconBtn label="Close" onClick={onClose}><X size={14} /></IconBtn>
      </div>
      {noteOpen && (
        <div className="mt-1.5 px-1 pb-1">
          <textarea
            autoFocus
            value={note}
            onChange={(e) => setNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) saveNote();
              e.stopPropagation();
            }}
            rows={3}
            placeholder="Write a note…"
            className="w-[300px] resize-none rounded-xl border border-white/10 bg-black/30 px-3 py-2 text-[13px] leading-snug outline-none placeholder:text-white/35 focus:border-white/25"
          />
          <div className="mt-1 flex items-center justify-end gap-2">
            <span className="mr-auto text-[10.5px] text-white/40">⌘/Ctrl + Enter to save</span>
            <button onClick={saveNote} className="rounded-lg bg-white/90 px-3 py-1 text-[12px] font-semibold text-black hover:bg-white">
              {editing ? "Save note" : "Highlight + note"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function IconBtn({ children, label, onClick, active, danger }: { children: React.ReactNode; label: string; onClick: () => void; active?: boolean; danger?: boolean }) {
  return (
    <button
      onClick={onClick}
      title={label}
      aria-label={label}
      className={`grid h-7 w-7 place-items-center rounded-full transition-colors ${active ? "bg-white/15" : "hover:bg-white/10"} ${danger ? "hover:text-rose-300" : ""} text-white/80 hover:text-white`}
    >
      {children}
    </button>
  );
}
