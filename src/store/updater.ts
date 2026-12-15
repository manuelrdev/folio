import { create } from "zustand";
import { isTauri } from "../lib/platform";
import type { Update } from "@tauri-apps/plugin-updater";

type Status = "idle" | "checking" | "available" | "none" | "downloading" | "ready" | "error";

interface UpdaterState {
  current: string;
  status: Status;
  update: Update | null;
  downloaded: number;
  total: number;
  error: string | null;
  modalOpen: boolean;
  init: () => Promise<void>;
  check: (manual?: boolean) => Promise<void>;
  install: () => Promise<void>;
  setModal: (v: boolean) => void;
}

export const useUpdater = create<UpdaterState>((set, get) => ({
  current: "0.2.0",
  status: "idle",
  update: null,
  downloaded: 0,
  total: 0,
  error: null,
  modalOpen: false,
  init: async () => {
    if (!isTauri) return;
    const { getVersion } = await import("@tauri-apps/api/app");
    set({ current: await getVersion() });
  },
  check: async (manual = false) => {
    if (get().status === "checking" || get().status === "downloading") return;
    if (!isTauri) {
      set({ status: manual ? "none" : "idle" });
      return;
    }
    set({ status: "checking", error: null });
    try {
      const { check } = await import("@tauri-apps/plugin-updater");
      const update = await check();
      if (update) {
        set({ status: "available", update, modalOpen: true });
      } else {
        set({ status: manual ? "none" : "idle", update: null });
        if (manual) setTimeout(() => get().status === "none" && set({ status: "idle" }), 3000);
      }
    } catch (e) {
      set({ status: manual ? "error" : "idle", error: String(e) });
    }
  },
  install: async () => {
    const update = get().update;
    if (!update) return;
    set({ status: "downloading", downloaded: 0, total: 0 });
    try {
      await update.downloadAndInstall((ev) => {
        if (ev.event === "Started") set({ total: ev.data.contentLength ?? 0 });
        else if (ev.event === "Progress") set({ downloaded: get().downloaded + ev.data.chunkLength });
        else if (ev.event === "Finished") set({ status: "ready" });
      });
      set({ status: "ready" });
      const { relaunch } = await import("@tauri-apps/plugin-process");
      await relaunch();
    } catch (e) {
      set({ status: "error", error: String(e) });
    }
  },
  setModal: (modalOpen) => set({ modalOpen }),
}));
