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
  /** replace (or add) books, e.g. from `book:updated` events */
  upsertBooks: (updates: Book[]) => void;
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
  upsertBooks: (updates) => {
    if (!updates.length) return;
    const pending = new Map(updates.map((b) => [b.id, b]));
    const books = get().books.map((x) => {
      const b = pending.get(x.id);
      if (!b) return x;
      pending.delete(x.id);
      return b;
    });
    books.unshift(...pending.values());
    set({ books, byId: new Map(books.map((x) => [x.id, x])) });
  },
  patchBook: (id, patch) => {
    const books = get().books.map((b) => (b.id === id ? { ...b, ...patch } : b));
    set({ books, byId: new Map(books.map((b) => [b.id, b])) });
  },
}));

/**
 * Background enrichment emits one `book:updated` per book; applying them one by
 * one would rebuild the library (and re-render every view of it) hundreds of
 * times. Batch them into one update every 300 ms instead.
 */
let pendingBooks: Book[] = [];
let bookTimer: ReturnType<typeof setTimeout> | null = null;
export function queueBookUpdate(b: Book) {
  pendingBooks.push(b);
  bookTimer ??= setTimeout(() => {
    bookTimer = null;
    const batch = pendingBooks;
    pendingBooks = [];
    useLibrary.getState().upsertBooks(batch);
  }, 300);
}

/** Coalesce bursts of `library-changed` events from the scanner. */
export function scheduleLibraryRefresh() {
  if (refreshTimer) return;
  refreshTimer = setTimeout(() => {
    refreshTimer = null;
    useLibrary.getState().refreshBooks();
  }, 400);
}
