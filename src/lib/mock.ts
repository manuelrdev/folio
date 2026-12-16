// In-browser mock backend so the UI can be previewed with `npm run dev` outside Tauri.
import type { Book, BookDetail, Collection, Highlight, Scope, Session, Stats } from "./types";

const titles: [string, string, string, string[], string][] = [
  ["The Lantern Cartographer", "Imara Vell", "epub", ["Fantasy"], "#d98c3b"],
  ["Orbit of Quiet Stars", "Tobias Renn", "epub", ["Science Fiction"], "#3b82f6"],
  ["A Winter Without Maps", "Sela Okafor", "epub", ["Literary Fiction"], "#94a3b8"],
  ["Signal From Ceres", "Dario Lune", "m4b", ["Science Fiction"], "#f59e0b"],
  ["Ironleaf Vol. 1", "Kaito Mirasu", "cbz", ["Manga", "Dark Fantasy"], "#ef4444"],
  ["Nebula Couriers #1", "Rhea Castell", "cbz", ["Comics", "Space Opera"], "#ec4899"],
  ["The Clockmaker's Daughter of Vey", "Anwen Hale", "epub", ["Fantasy"], "#b45309"],
  ["How Minds Decide", "Dr. Lena Ortiz", "pdf", ["Psychology"], "#22d3ee"],
  ["Neon Tidewater", "Jax Moreau", "mobi", ["Cyberpunk", "Science Fiction"], "#10b981"],
  ["Ten Thousand Harvests", "Priya Nandakumar", "m4b", ["History"], "#e11d48"],
  ["Sky Pirates of Aero Vol. 1", "Haru Tenzo", "cbz", ["Manga", "Adventure"], "#f97316"],
  ["The Burrow Beneath the Hill", "Edwin Marsh", "epub", ["Fantasy"], "#65a30d"],
  ["Pilgrims of the Shrike Gate", "Corin Vasque", "epub", ["Science Fiction"], "#7c3aed"],
  ["Small Habits, Big Tides", "Mara Quill", "m4b", ["Self-Help"], "#eab308"],
  ["The Night Watchers", "Owen Graves", "cbz", ["Comics"], "#facc15"],
  ["Three Suns Rising", "Lin Haowen", "epub", ["Science Fiction"], "#0ea5e9"],
  ["The House of Tides", "Cassia Fenwick", "epub", ["Fantasy"], "#2dd4bf"],
  ["Letters From the Ridge", "Ruth Calder", "fb2", ["Memoir"], "#a3a3a3"],
  ["Shatter City Vol. 1", "Ren Okabe", "cbz", ["Manga", "Cyberpunk"], "#dc2626"],
  ["Alone on Red Dust", "Felix Ambrose", "epub", ["Science Fiction"], "#ea580c"],
  ["The Sunlit Companion", "Noor Haddad", "epub", ["Literary Fiction"], "#fcd34d"],
  ["Ashborn", "Vera Stroud", "m4b", ["Fantasy"], "#6366f1"],
  ["Bone Queen of the Ninth Moon", "Tamsin Rook", "epub", ["Fantasy", "Science Fiction"], "#a1a1aa"],
  ["Spirits of the Valley: Art Book", "Studio Lumen", "pdf", ["Art"], "#14b8a6"],
];

const day = 86400000;
const now = Date.now();
const books: Book[] = titles.map(([title, author, fmt, genres, color], i) => {
  const cat = ["m4b"].includes(fmt) ? "audio" : ["cbz", "cbr"].includes(fmt) ? "comic" : "book";
  const progress = [0, 0.12, 0.47, 0.83, 1, 0, 0.3][i % 7];
  return {
    id: i + 1,
    title,
    authors: [author],
    series: title.includes("Vol.") ? title.split(" Vol.")[0] : null,
    seriesIndex: title.includes("Vol.") ? 1 : null,
    genres,
    formats: i === 0 ? ["epub", "m4b"] : [fmt],
    categories: i === 0 ? ["audio", "book"] : [cat as Book["categories"][number]],
    progress,
    status: progress >= 1 ? "completed" : progress > 0 ? "reading" : "unread",
    rating: [0, 5, 4, 3, 5, 4, 0][i % 7],
    dateAdded: now - i * day * 3,
    lastOpened: progress > 0 ? now - i * day : null,
    finishDate: progress >= 1 ? now - i * day * 4 : null,
    startDate: progress > 0 ? now - i * day * 9 : null,
    cover320: null,
    cover640: null,
    palette: { dominant: color, vibrant: color, lightVibrant: color, darkMuted: "#111827", accentSafe: color },
    pageCount: cat === "audio" ? null : 120 + i * 37,
    duration: cat === "audio" ? 36000 + i * 900 : null,
    publisher: "Lumen House",
    published: `${1960 + i * 2}-01-01`,
    language: "en",
    mangaRtl: cat === "comic" && genres.includes("Manga"),
    primaryFileId: i + 1,
  };
});

const activity = Array.from({ length: 120 }, (_, i) => {
  const d = new Date(now - (119 - i) * day);
  const seconds = Math.random() > 0.3 ? Math.round(600 + Math.random() * 4800) : 0;
  return {
    day: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    seconds,
    sessions: seconds ? 1 + Math.round(Math.random() * 2) : 0,
    progress: seconds / 40000,
  };
}).filter((a) => a.seconds > 0);

const sessions: Session[] = Array.from({ length: 12 }, (_, i) => ({
  id: i + 1,
  bookId: (i % 6) + 1,
  fileId: (i % 6) + 1,
  started: now - i * day * 0.7 - 3600000,
  ended: now - i * day * 0.7,
  seconds: 900 + i * 300,
  startProgress: 0.1 + i * 0.03,
  endProgress: 0.13 + i * 0.03,
  title: books[i % 6].title,
}));

const highlights: Highlight[] = [
  { id: 1, uid: "a1", bookId: 1, fileId: 1, location: "", text: "Every map is a promise that someone, once, came back.", note: "Theme of return: compare with the final chapter.", color: "yellow", position: 1, chapter: "Chapter 1", created: now - day, updated: now - day, bookTitle: "The Lantern Cartographer" },
  { id: 3, uid: "a3", bookId: 1, fileId: 1, location: "", text: "Cartographers do not draw the world; they draw what they are willing to believe about it.", note: null, color: "blue", position: 2, chapter: "Chapter 1", created: now - day * 3, updated: now - day * 3, bookTitle: "The Lantern Cartographer" },
  { id: 4, uid: "a4", bookId: 1, fileId: 1, location: "", text: "A lighthouse is a sentence the coast repeats all night.", note: "Lovely metaphor — use in essay intro?", color: "purple", position: 3, chapter: "Chapter 4", created: now - day * 4, updated: now - day * 4, bookTitle: "The Lantern Cartographer" },
  { id: 2, uid: "a2", bookId: 17, fileId: 17, location: "", text: "The tide keeps every secret it is given, and returns them only to the patient.", note: null, color: "green", position: 1, chapter: "Prologue", created: now - day * 2, updated: now - day * 2, bookTitle: "The House of Tides" },
];

let collections: Collection[] = [{ id: 1, name: "Favourites", bookIds: [1, 7, 17] }];
let scopes: Scope[] = [
  { id: 1, name: "Unread Sci-Fi", icon: "sparkles", rules: { match: "all", rules: [{ field: "status", op: "is", value: "unread" }, { field: "genre", op: "contains", value: "science fiction" }] } },
  { id: 2, name: "Audio Books", icon: "headphones", rules: { match: "all", rules: [{ field: "format", op: "is", value: "audio" }] } },
  { id: 3, name: "Rated 4+ Stars", icon: "star", rules: { match: "all", rules: [{ field: "rating", op: "gte", value: "4" }] } },
];
const settings: Record<string, unknown> = { userName: "Reader" };

export async function mockInvoke(cmd: string, args: any = {}): Promise<unknown> {
  switch (cmd) {
    case "app_paths": return { dataDir: "/mock", coverDir: "/mock/covers", metadataDir: "/mock/metadata" };
    case "remote_books": return [{
      syncId: "isbn-9780000000123", title: "Orbital Mechanics for Students", authors: ["H. Calder"], isbn: null, coverUrl: null,
      pageCount: 412, duration: null, status: "reading", rating: 0, progress: 0.37, format: "pdf", location: "153",
      lastOpened: now - 3_600_000, updatedAt: now - 3_600_000, device: "Windows-4f2a9c",
    }];
    case "sync_status": return { backend: "folder", folder: "/Users/you/Library/Mobile Documents/com~apple~CloudDocs/Folio", gistConnected: false, gistId: null, lastSync: now - 120_000, lastError: null, running: false, device: "Mac-81bd03" };
    case "get_watch_status": return [];
    case "enrich_missing": return 0;
    case "search_online": return [];
    case "add_highlight": {
      const h: Highlight = { id: Date.now(), uid: String(Date.now()), bookId: args.bookId, fileId: args.fileId, location: args.location, text: args.text,
        note: args.note, color: args.color ?? "yellow", position: args.position ?? 0, chapter: args.chapter, created: Date.now(), updated: Date.now(), bookTitle: "" };
      highlights.push(h);
      return h;
    }
    case "get_library": return books;
    case "get_book": {
      const b = books.find((x) => x.id === args.id)!;
      const detail: BookDetail = {
        ...b,
        description: "When a faint, repeating signal reaches a mining outpost on Ceres, a lone engineer must decide whether to answer — and what it will cost the people she left behind. (Sample data for the browser preview.)",
        review: null,
        isbn: "9780000000002",
        files: b.formats.map((f, i) => ({
          id: b.id * 10 + i, path: `/Books/${b.title}.${f}`, format: f, size: 2_400_000 + i * 90_000_000,
          fileCount: 1, progress: b.progress, location: null,
          chapters: f === "m4b" ? [{ title: "Opening", start: 0, part: 0 }, { title: "Chapter 1", start: 900, part: 0 }] : null,
          parts: f === "m4b" ? [{ path: "", duration: b.duration ?? 36000, title: b.title }] : null, updated: now,
        })),
        collections: collections.filter((c) => c.bookIds.includes(b.id)).map((c) => c.id),
        syncId: `isbn-${b.id}`, metaFetched: null, coverSource: "embedded", metaLocked: false, subjects: ["Science fiction", "Space opera"],
      };
      return detail;
    }
    case "get_sessions": return sessions.filter((s) => s.bookId === args.bookId);
    case "get_history": return sessions;
    case "get_stats": {
      const stats: Stats = {
        activity, hourly: Array.from({ length: 24 }, (_, h) => (h > 19 || h < 1 ? 4000 : h > 7 && h < 9 ? 1500 : 200)),
        finished: books.filter((b) => b.finishDate).map((b) => [b.id, b.finishDate!]),
        totalSeconds: activity.reduce((a, b) => a + b.seconds, 0), totalSessions: 140, avgSession: 1900,
      };
      return stats;
    }
    case "list_highlights": return args.bookId ? highlights.filter((h) => h.bookId === args.bookId) : highlights;
    case "list_collections": return collections;
    case "create_collection": { const id = Date.now(); collections = [...collections, { id, name: args.name, bookIds: [] }]; return id; }
    case "set_in_collection": {
      collections = collections.map((c) => c.id !== args.collectionId ? c : { ...c, bookIds: args.member ? [...c.bookIds, args.bookId] : c.bookIds.filter((x) => x !== args.bookId) });
      return null;
    }
    case "list_scopes": return scopes;
    case "save_scope": { const id = args.id ?? Date.now(); scopes = [...scopes.filter((s) => s.id !== id), { id, name: args.name, icon: args.icon, rules: args.rules }]; return id; }
    case "delete_scope": scopes = scopes.filter((s) => s.id !== args.id); return null;
    case "get_settings": return settings;
    case "set_setting": settings[args.key] = args.value; return null;
    case "get_library_folders": return ["/Users/you/Books"];
    case "list_bookmarks": return [];
    case "canonical_genres": return ["Fantasy", "Science Fiction", "Fiction", "Mathematics", "Computer Science"];
    case "update_book": {
      const b = books.find((x) => x.id === args.id);
      if (b) Object.assign(b, args.patch);
      return null;
    }
    default: return null;
  }
}
