import { create } from "zustand";
import { api } from "../lib/api";
import type { Book, Collection, ScanProgress, Scope, Stats } from "../lib/types";

interface LibraryState {
  books: Book[];
  byId: Map<number, Book>;
  collections: Collection[];
  scopes: Scope[];
  stats: Stats | null;
  scan: ScanProgress;
  loaded: boolean;
  load: () => Promise<void>;
  refreshBooks: () => Promise<void>;
  refreshCollections: () => Promise<void>;
  refreshScopes: () => Promise<void>;
  refreshStats: () => Promise<void>;
  patchBook: (id: number, patch: Partial<Book>) => void;
  /** replace (or add) one book from a `book:updated` event */
  upsertBook: (b: Book) => void;
}

let refreshTimer: ReturnType<typeof setTimeout> | null = null;

export const useLibrary = create<LibraryState>((set, get) => ({
  books: [],
  byId: new Map(),
  collections: [],
  scopes: [],
  stats: null,
  scan: { running: false, done: 0, total: 0, phase: "idle" },
  loaded: false,
  load: async () => {
    await Promise.all([get().refreshBooks(), get().refreshCollections(), get().refreshScopes(), get().refreshStats()]);
    set({ loaded: true });
  },
  refreshBooks: async () => {
    const books = await api.getLibrary();
    set({ books, byId: new Map(books.map((b) => [b.id, b])) });
  },
  refreshCollections: async () => set({ collections: await api.listCollections() }),
  refreshScopes: async () => set({ scopes: await api.listScopes() }),
  refreshStats: async () => set({ stats: await api.getStats() }),
  upsertBook: (b) => {
    const cur = get().books;
    const books = cur.some((x) => x.id === b.id) ? cur.map((x) => (x.id === b.id ? b : x)) : [b, ...cur];
    set({ books, byId: new Map(books.map((x) => [x.id, x])) });
  },
  patchBook: (id, patch) => {
    const books = get().books.map((b) => (b.id === id ? { ...b, ...patch } : b));
    set({ books, byId: new Map(books.map((b) => [b.id, b])) });
  },
}));

/** Coalesce bursts of `library-changed` events from the scanner. */
export function scheduleLibraryRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    useLibrary.getState().refreshBooks();
  }, 400);
}
