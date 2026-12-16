import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { isTauri } from "./platform";
import type {
  Book, BookDetail, Bookmark, Collection, Highlight, OnlineMeta, Scope, ScopeRules, Session, Stats,
  SyncBook, SyncStatus, WatchStatus, EnrichReport,
} from "./types";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauri) {
    const { mockInvoke } = await import("./mock");
    return mockInvoke(cmd, args) as T;
  }
  return tauriInvoke<T>(cmd, args);
}

export type GroupKind = "genre" | "series" | "publisher";

export const api = {
  appPaths: () => invoke<{ dataDir: string; coverDir: string; metadataDir: string }>("app_paths"),
  getLibrary: () => invoke<Book[]>("get_library"),
  getBook: (id: number) => invoke<BookDetail>("get_book", { id }),
  updateBook: (id: number, patch: Record<string, unknown>) => invoke<void>("update_book", { id, patch }),
  canonicalGenres: () => invoke<string[]>("canonical_genres"),
  /** rename a genre / series / publisher everywhere; renaming onto an existing name merges */
  renameGroup: (kind: GroupKind, from: string, to: string) => invoke<number>("rename_group", { kind, from, to }),
  assignGroup: (kind: GroupKind, ids: number[], value: string) => invoke<void>("assign_group", { kind, ids, value }),
  saveProgress: (fileId: number, progress: number, location: string | null) =>
    invoke<void>("save_progress", { fileId, progress, location }),
  touchBook: (id: number) => invoke<void>("touch_book", { id }),
  startSession: (bookId: number, fileId: number | null, progress: number) =>
    invoke<number>("start_session", { bookId, fileId, progress }),
  updateSession: (id: number, seconds: number, progress: number) =>
    invoke<void>("update_session", { id, seconds, progress }),
  getSessions: (bookId: number) => invoke<Session[]>("get_sessions", { bookId }),
  getHistory: (limit = 200) => invoke<Session[]>("get_history", { limit }),
  getStats: () => invoke<Stats>("get_stats"),
  listHighlights: (bookId?: number) => invoke<Highlight[]>("list_highlights", { bookId: bookId ?? null }),
  addHighlight: (h: {
    bookId: number; fileId: number | null; location: string; text: string;
    note?: string | null; color?: string; position?: number; chapter?: string | null;
  }) => invoke<Highlight>("add_highlight", { note: null, color: null, position: 0, chapter: null, ...h }),
  updateHighlight: (id: number, note: string | null, color?: string | null) =>
    invoke<void>("update_highlight", { id, note, color: color ?? null }),
  deleteHighlight: (id: number) => invoke<void>("delete_highlight", { id }),
  listBookmarks: (bookId: number) => invoke<Bookmark[]>("list_bookmarks", { bookId }),
  addBookmark: (bookId: number, fileId: number | null, location: string, label: string | null) =>
    invoke<number>("add_bookmark", { bookId, fileId, location, label }),
  deleteBookmark: (id: number) => invoke<void>("delete_bookmark", { id }),
  listCollections: () => invoke<Collection[]>("list_collections"),
  createCollection: (name: string) => invoke<number>("create_collection", { name }),
  renameCollection: (id: number, name: string) => invoke<void>("rename_collection", { id, name }),
  deleteCollection: (id: number) => invoke<void>("delete_collection", { id }),
  setInCollection: (collectionId: number, bookId: number, member: boolean) =>
    invoke<void>("set_in_collection", { collectionId, bookId, member }),
  listScopes: () => invoke<Scope[]>("list_scopes"),
  saveScope: (id: number | null, name: string, icon: string | null, rules: ScopeRules) =>
    invoke<number>("save_scope", { id, name, icon, rules }),
  deleteScope: (id: number) => invoke<void>("delete_scope", { id }),
  getSettings: () => invoke<Record<string, unknown>>("get_settings"),
  setSetting: (key: string, value: unknown) => invoke<void>("set_setting", { key, value }),
  getLibraryFolders: () => invoke<string[]>("get_library_folders"),
  addLibraryFolder: (path: string) => invoke<string[]>("add_library_folder", { path }),
  removeLibraryFolder: (path: string) => invoke<string[]>("remove_library_folder", { path }),
  rescan: () => invoke<void>("rescan_library"),
  getHtmlContent: (fileId: number) => invoke<string>("get_html_content", { fileId }),
  comicInfo: (fileId: number) => invoke<{ count: number; names: string[] }>("comic_info", { fileId }),
  setCover: (bookId: number, opts: { dataBase64?: string; path?: string; onlyIfMissing?: boolean; source?: string }) =>
    invoke<void>("set_cover", {
      bookId,
      dataBase64: opts.dataBase64 ?? null,
      path: opts.path ?? null,
      onlyIfMissing: opts.onlyIfMissing ?? false,
      source: opts.source ?? null,
    }),
  resetMetadataLock: (id: number) => invoke<void>("reset_metadata_lock", { id }),
  setPageCount: (bookId: number, pages: number) => invoke<void>("set_page_count", { bookId, pages }),
  fetchBookInfo: (id: number) => invoke<{ book: BookDetail; report: EnrichReport }>("fetch_book_info", { id }),
  searchOnline: (title: string, author: string | null, isbn: string | null) =>
    invoke<OnlineMeta[]>("search_online", { title, author, isbn }),
  applyOnline: (id: number, meta: OnlineMeta) => invoke<BookDetail>("apply_online", { id, meta }),
  enrichMissing: () => invoke<number>("enrich_missing"),
  watchStatus: () => invoke<WatchStatus[]>("get_watch_status"),
  syncStatus: () => invoke<SyncStatus>("sync_status"),
  syncNow: () => invoke<{ pulled: number; pushed: number; remoteOnly: number }>("sync_now"),
  syncSetToken: (token: string | null) => invoke<void>("sync_set_token", { token }),
  syncConfigure: (backend: SyncStatus["backend"], folder: string | null) => invoke<void>("sync_configure", { backend, folder }),
  remoteBooks: () => invoke<SyncBook[]>("remote_books"),
  linkRemoteBook: (syncId: string, path: string) => invoke<void>("link_remote_book", { syncId, path }),
};
