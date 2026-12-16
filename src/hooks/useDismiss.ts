import { useEffect, useRef, type RefObject } from "react";

/**
 * Close a popover on Escape or on a pointer press outside `ref`. Presses inside
 * an element matching `ignore` (usually the popover's own toggle) are left to it.
 */
export function useDismiss(ref: RefObject<HTMLElement | null>, onClose: () => void, ignore?: string, active = true) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    if (!active) return;
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t) || (ignore && t.closest(ignore))) return;
      close.current();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && close.current();
    window.addEventListener("pointerdown", down);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down);
      window.removeEventListener("keydown", key);
    };
  }, [ref, ignore, active]);
}
