import { create } from "zustand";

/** Background library enrichment progress (Rust metadata workers + PDF cover queue). */
interface EnrichState {
  meta: { done: number; total: number; current: string | null };
  covers: { done: number; total: number };
  setMeta: (m: EnrichState["meta"]) => void;
  setCovers: (c: EnrichState["covers"]) => void;
}

export const useEnrich = create<EnrichState>((set) => ({
  meta: { done: 0, total: 0, current: null },
  covers: { done: 0, total: 0 },
  setMeta: (meta) => set({ meta }),
  setCovers: (covers) => set({ covers }),
}));
