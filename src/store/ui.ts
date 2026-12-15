import { create } from "zustand";
import type { Collection, Scope } from "../lib/types";

interface UIState {
  palette: boolean;
  setPalette: (v: boolean) => void;
  scopeEditor: { open: boolean; scope: Scope | null };
  openScopeEditor: (s: Scope | null) => void;
  closeScopeEditor: () => void;
  collectionEditor: { open: boolean; collection: Collection | null };
  openCollectionEditor: (c: Collection | null) => void;
  closeCollectionEditor: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

export const useUI = create<UIState>((set) => ({
  palette: false,
  setPalette: (palette) => set({ palette }),
  scopeEditor: { open: false, scope: null },
  openScopeEditor: (scope) => set({ scopeEditor: { open: true, scope } }),
  closeScopeEditor: () => set((s) => ({ scopeEditor: { ...s.scopeEditor, open: false } })),
  collectionEditor: { open: false, collection: null },
  openCollectionEditor: (collection) => set({ collectionEditor: { open: true, collection } }),
  closeCollectionEditor: () => set((s) => ({ collectionEditor: { ...s.collectionEditor, open: false } })),
  toast: null,
  showToast: (toast) => {
    if (toastTimer) clearTimeout(toastTimer);
    set({ toast });
    toastTimer = setTimeout(() => set({ toast: null }), 2600);
  },
}));
