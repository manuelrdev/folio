import { create } from "zustand";

/** Whether background animation should run (focus, minimised, reader open, eco mode). */
interface ActivityState {
  focused: boolean;
  visible: boolean;
  setFocused: (v: boolean) => void;
  setVisible: (v: boolean) => void;
}

export const useActivity = create<ActivityState>((set) => ({
  focused: true,
  visible: true,
  setFocused: (focused) => set({ focused }),
  setVisible: (visible) => set({ visible }),
}));
