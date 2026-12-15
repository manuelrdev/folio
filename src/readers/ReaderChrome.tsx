import { ChevronLeft } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { isMac } from "../lib/platform";
import { titlebarProps } from "../lib/windowDrag";

interface Props {
  title: string;
  subtitle?: string;
  onClose: () => void;
  tools?: ReactNode;
  bottomLeft?: ReactNode;
  bottomRight?: ReactNode;
  bottomCenter?: ReactNode;
  bg: string;
  fg: string;
  chrome: string;
  children: ReactNode;
  pinned?: boolean;
  /** docked right sidebar (e.g. Highlights & Notes outline); shrinks the reading viewport */
  aside?: ReactNode;
}

/** Full-screen reader frame with an auto-hiding top toolbar and a minimal bottom bar. */
export function ReaderChrome({ title, subtitle, onClose, tools, bottomLeft, bottomRight, bottomCenter, bg, fg, chrome, children, pinned, aside }: Props) {
  const [visible, setVisible] = useState(true);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const poke = useCallback(() => {
    setVisible(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setVisible(false), 2600);
  }, []);
  useEffect(() => {
    poke();
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [poke]);
  const show = visible || pinned || !!aside;

  return (
    <div className="fixed inset-0 z-[60] flex flex-col" style={{ background: bg, color: fg }} onMouseMove={poke}>
      <AnimatePresence>
        {show && (
          <motion.div
            initial={{ y: -56, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -56, opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            {...titlebarProps}
            className={`absolute inset-x-0 top-0 z-20 flex h-12 items-center gap-3 border-b px-3 backdrop-blur-xl ${isMac ? "pl-[80px]" : ""}`}
            style={{ background: chrome, borderColor: "rgba(127,127,127,0.18)" }}
            onMouseEnter={() => timer.current && clearTimeout(timer.current)}
          >
            <button onClick={onClose} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm opacity-80 hover:bg-black/10 hover:opacity-100" aria-label="Close reader">
              <ChevronLeft size={18} /> Library
            </button>
            <div className="min-w-0 flex-1 text-center">
              <div className="truncate text-[13px] font-medium">{title}</div>
              {subtitle && <div className="truncate text-[11px] opacity-60">{subtitle}</div>}
            </div>
            <div className="flex items-center gap-1">{tools}</div>
          </motion.div>
        )}
      </AnimatePresence>
      <div className="flex min-h-0 flex-1">
        <div className="relative min-h-0 min-w-0 flex-1">{children}</div>
        <AnimatePresence initial={false}>
          {aside && (
            <motion.aside
              key="aside"
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 340, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="relative shrink-0 overflow-hidden border-l pt-12"
              style={{ borderColor: "rgba(127,127,127,0.18)", background: chrome }}
            >
              <div className="h-full w-[340px]">{aside}</div>
            </motion.aside>
          )}
        </AnimatePresence>
      </div>
      <div className="flex h-8 shrink-0 items-center justify-between px-5 text-[11.5px] tabular-nums opacity-60">
        <span>{bottomLeft}</span>
        <span className="truncate px-4">{bottomCenter}</span>
        <span>{bottomRight}</span>
      </div>
    </div>
  );
}

export function ToolBtn({ children, label, onClick, active }: { children: ReactNode; label: string; onClick: () => void; active?: boolean }) {
  return (
    <button onClick={onClick} title={label} aria-label={label}
      className={`rounded-lg p-2 transition-colors hover:bg-black/10 ${active ? "bg-black/10 opacity-100" : "opacity-75 hover:opacity-100"}`}>
      {children}
    </button>
  );
}

export function Panel({ open, side = "left", children, bg, fg, onClose }: { open: boolean; side?: "left" | "right"; children: ReactNode; bg: string; fg: string; onClose: () => void }) {
  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div className="absolute inset-0 z-30 bg-black/20" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.div
            className={`absolute bottom-0 top-0 z-40 flex w-[340px] flex-col border-black/10 shadow-2xl ${side === "left" ? "left-0 border-r" : "right-0 border-l"}`}
            style={{ background: bg, color: fg }}
            initial={{ x: side === "left" ? -360 : 360 }}
            animate={{ x: 0 }}
            exit={{ x: side === "left" ? -360 : 360 }}
            transition={{ type: "spring", stiffness: 340, damping: 34 }}
          >
            {children}
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
