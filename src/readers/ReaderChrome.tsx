import { ChevronLeft, Eye } from "lucide-react";
import { AnimatePresence, motion } from "motion/react";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { isMac } from "../lib/platform";
import { titlebarProps } from "../lib/windowDrag";
import { useSettings } from "../store/settings";
import { eyeComfortColor } from "./eyeComfort";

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

/** Edge zones (px) that reveal the floating bars. */
const TOP_ZONE = 56;
const BOTTOM_ZONE = 48;

/**
 * Full-screen reader frame. The page area always fills the whole window; the top
 * toolbar and bottom status bar are translucent overlays that appear only when the
 * pointer nears the top / bottom edge (or a panel pins them), so they never take
 * height away from the book.
 */
export function ReaderChrome({ title, subtitle, onClose, tools, bottomLeft, bottomRight, bottomCenter, bg, fg, chrome, children, pinned, aside }: Props) {
  const [top, setTop] = useState(true);
  const [bottom, setBottom] = useState(true);
  const hovering = useRef<"top" | "bottom" | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const hideSoon = useCallback((ms: number) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      if (hovering.current !== "top") setTop(false);
      if (hovering.current !== "bottom") setBottom(false);
    }, ms);
  }, []);

  // show both briefly on open so the controls are discoverable
  useEffect(() => {
    hideSoon(2200);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [hideSoon]);

  const onMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - box.top;
    if (y < TOP_ZONE) {
      setTop(true);
      if (timer.current) clearTimeout(timer.current);
    } else if (y > box.height - BOTTOM_ZONE) {
      setBottom(true);
      if (timer.current) clearTimeout(timer.current);
    } else if (top || bottom) {
      hideSoon(700);
    }
  };

  const showTop = top || !!pinned;
  const eyeComfort = useSettings((s) => s.eyeComfort);
  const warmth = useSettings((s) => s.eyeComfortWarmth);
  const setSetting = useSettings((s) => s.set);
  const ease = [0.22, 1, 0.36, 1] as const;

  return (
    <div className="fixed inset-0 z-[60] flex" style={{ background: bg, color: fg }}>
      <div className="relative min-h-0 min-w-0 flex-1" onMouseMove={onMove} onMouseLeave={() => hideSoon(400)}>
        {children}
        {/* Eye Comfort: warm multiply tint over the page only (toolbars stay neutral), never catches input */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-20 mix-blend-multiply transition-opacity duration-300"
          style={{ background: eyeComfortColor(warmth), opacity: eyeComfort ? 1 : 0 }}
        />
        <AnimatePresence>
          {showTop && (
            <motion.div
              key="top"
              initial={{ y: -56, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: -56, opacity: 0 }}
              transition={{ duration: 0.22, ease }}
              {...titlebarProps}
              className={`absolute inset-x-0 top-0 z-30 flex h-12 items-center gap-3 border-b px-3 shadow-[0_8px_30px_-12px_rgba(0,0,0,0.5)] backdrop-blur-xl ${isMac ? "pl-[80px]" : ""}`}
              style={{ background: chrome, borderColor: "rgba(127,127,127,0.18)" }}
              onMouseEnter={() => { hovering.current = "top"; if (timer.current) clearTimeout(timer.current); }}
              onMouseLeave={() => { hovering.current = null; hideSoon(700); }}
            >
              <button onClick={onClose} className="flex items-center gap-1 rounded-lg px-2 py-1 text-sm opacity-80 hover:bg-black/10 hover:opacity-100" aria-label="Close reader">
                <ChevronLeft size={18} /> Library
              </button>
              <div className="min-w-0 flex-1 text-center">
                <div className="truncate text-[13px] font-medium">{title}</div>
                {subtitle && <div className="truncate text-[11px] opacity-60">{subtitle}</div>}
              </div>
              <div className="flex items-center gap-1">
                {eyeComfort && (
                  <input
                    type="range" min={0} max={1} step={0.05} value={warmth}
                    onChange={(e) => setSetting("eyeComfortWarmth", +e.target.value)}
                    className="h-1 w-20 cursor-pointer accent-amber-500" aria-label="Eye Comfort warmth" title="Warmth"
                  />
                )}
                <ToolBtn label={eyeComfort ? "Eye Comfort: on" : "Eye Comfort (warm light)"} onClick={() => setSetting("eyeComfort", !eyeComfort)} active={eyeComfort}>
                  <Eye size={17} className={eyeComfort ? "text-amber-500" : ""} />
                </ToolBtn>
                <span className="mx-1 h-5 w-px bg-current opacity-20" />
                {tools}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <AnimatePresence>
          {bottom && (
            <motion.div
              key="bottom"
              initial={{ y: 32, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 32, opacity: 0 }}
              transition={{ duration: 0.2, ease }}
              className="absolute inset-x-0 bottom-0 z-30 flex h-8 items-center justify-between px-5 text-[11.5px] tabular-nums backdrop-blur-xl"
              style={{ background: chrome }}
              onMouseEnter={() => { hovering.current = "bottom"; if (timer.current) clearTimeout(timer.current); }}
              onMouseLeave={() => { hovering.current = null; hideSoon(700); }}
            >
              <span className="opacity-75">{bottomLeft}</span>
              <span className="truncate px-4 opacity-75">{bottomCenter}</span>
              <span className="opacity-75">{bottomRight}</span>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      <AnimatePresence initial={false}>
        {aside && (
          <motion.aside
            key="aside"
            initial={{ width: 0, opacity: 0 }}
            animate={{ width: 340, opacity: 1 }}
            exit={{ width: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease }}
            className="relative shrink-0 overflow-hidden border-l"
            style={{ borderColor: "rgba(127,127,127,0.18)", background: chrome }}
          >
            <div className={`h-full w-[340px] ${isMac ? "pt-7" : ""}`}>{aside}</div>
          </motion.aside>
        )}
      </AnimatePresence>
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
