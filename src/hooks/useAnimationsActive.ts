import { useActivity } from "../store/activity";
import { useReader } from "../store/reader";
import { useSettings } from "../store/settings";

/** True when ambient animations may run. */
export function useAnimationsActive(): boolean {
  const focused = useActivity((s) => s.focused);
  const visible = useActivity((s) => s.visible);
  const reader = useReader((s) => s.open);
  const eco = useSettings((s) => s.ecoMode);
  const reduced = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  return focused && visible && !reader && !eco && !reduced;
}
