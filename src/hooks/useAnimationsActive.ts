import { useActivity } from "../store/activity";
import { usePlayer } from "../store/player";
import { useReader } from "../store/reader";
import { useSettings } from "../store/settings";

/** True when ambient animations may run: never behind a reader or the full-screen player. */
export function useAnimationsActive(): boolean {
  const focused = useActivity((s) => s.focused);
  const visible = useActivity((s) => s.visible);
  const reduced = useActivity((s) => s.reducedMotion);
  const reader = useReader((s) => !!s.open);
  const player = usePlayer((s) => s.expanded);
  const eco = useSettings((s) => s.ecoMode);
  return focused && visible && !reader && !player && !eco && !reduced;
}
