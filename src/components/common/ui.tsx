import { Star } from "lucide-react";
import { motion, AnimatePresence } from "motion/react";
import { useEffect, type ReactNode } from "react";

export function ProgressBar({ value, className = "", height = "h-1" }: { value: number; className?: string; height?: string }) {
  return (
    <div className={`w-full overflow-hidden rounded-full bg-white/10 ${height} ${className}`}>
      <div className="progress-fill h-full rounded-full" style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} />
    </div>
  );
}

export function StarRating({ value, onChange, size = 18 }: { value: number; onChange?: (v: number) => void; size?: number }) {
  return (
    <div className="flex items-center gap-0.5" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button
          key={n}
          type="button"
          disabled={!onChange}
          onClick={() => onChange?.(n === value ? 0 : n)}
          className="transition-transform hover:scale-110 disabled:cursor-default disabled:hover:scale-100"
          aria-label={`${n} star${n > 1 ? "s" : ""}`}
        >
          <Star
            size={size}
            className={n <= value ? "fill-amber-400 text-amber-400" : "text-white/25"}
            strokeWidth={1.6}
          />
        </button>
      ))}
    </div>
  );
}

export function Badge({ children, accent = false }: { children: ReactNode; accent?: boolean }) {
  return (
    <span
      className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${
        accent ? "bg-[color-mix(in_srgb,var(--theme-accent)_18%,transparent)] text-accent" : "bg-white/10 text-ink-soft"
      }`}
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  children,
  width = "max-w-lg",
  title,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: string;
  title?: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/50 p-6 backdrop-blur-sm"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => e.target === e.currentTarget && onClose()}
        >
          <motion.div
            className={`glass-strong glass-lit w-full ${width} rounded-2xl p-6 shadow-2xl`}
            initial={{ opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
          >
            {title && <h2 className="mb-4 text-lg font-semibold">{title}</h2>}
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Drawer({ open, onClose, children, title }: { open: boolean; onClose: () => void; children: ReactNode; title?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="fixed inset-0 z-[70] bg-black/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            className="glass-strong fixed bottom-0 right-0 top-0 z-[71] flex w-[440px] max-w-[92vw] flex-col border-l border-line"
            initial={{ x: "100%" }}
            animate={{ x: 0 }}
            exit={{ x: "100%" }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
          >
            {title && <div className="border-b border-line px-6 py-4 text-base font-semibold">{title}</div>}
            <div className="flex-1 overflow-y-auto px-6 py-5">{children}</div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}

export function Card({ children, className = "", lit = false }: { children: ReactNode; className?: string; lit?: boolean }) {
  return <div className={`glass rounded-2xl ${lit ? "glass-lit" : ""} ${className}`}>{children}</div>;
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex items-end justify-between">
      <h2 className="text-[15px] font-semibold tracking-tight text-ink">{children}</h2>
      {action}
    </div>
  );
}

/**
 * Pill switch. Track 44×24, thumb 20×20 with a 2px inset on every side, so the
 * thumb travels 44 − 20 − 2·2 = 20px. Positions are explicit (left/top + translateX):
 * an absolutely positioned child of a <button> would otherwise sit at its static,
 * centred position.
 */
export function Toggle({ checked, onChange, label }: { checked: boolean; onChange: (v: boolean) => void; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative box-border inline-block h-6 w-11 shrink-0 overflow-hidden rounded-full p-0 align-middle outline-none transition-colors duration-200 focus-visible:ring-2 focus-visible:ring-accent/60 ${checked ? "bg-accent" : "bg-white/15"}`}
    >
      <span
        aria-hidden
        className="absolute left-0.5 top-0.5 block h-5 w-5 rounded-full bg-white shadow-[0_1px_3px_rgba(0,0,0,0.35)] transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]"
        style={{ transform: `translateX(${checked ? 20 : 0}px)` }}
      />
    </button>
  );
}

export function Empty({ icon, title, children }: { icon: ReactNode; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
      <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/5 text-ink-soft">{icon}</div>
      <div className="text-base font-semibold">{title}</div>
      {children && <div className="max-w-sm text-sm text-ink-soft">{children}</div>}
    </div>
  );
}
