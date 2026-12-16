import { create } from "zustand";

/** Whether background animation should run (focus, minimised, reduced motion). */
interface ActivityState {
  focused: boolean;
  visible: boolean;
  reducedMotion: boolean;
  setFocused: (v: boolean) => void;
  setVisible: (v: boolean) => void;
}

const motionQuery = typeof window !== "undefined" ? window.matchMedia?.("(prefers-reduced-motion: reduce)") : undefined;

export const useActivity = create<ActivityState>((set) => ({
  focused: true,
  visible: true,
  reducedMotion: !!motionQuery?.matches,
  setFocused: (focused) => set({ focused }),
  setVisible: (visible) => set({ visible }),
}));

motionQuery?.addEventListener?.("change", (e) => useActivity.setState({ reducedMotion: e.matches }));
