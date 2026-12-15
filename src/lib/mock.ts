// In-browser mock backend so the UI can be previewed with `npm run dev` outside Tauri.
import type { Book, BookDetail, Collection, Highlight, Scope, Session, Stats } from "./types";

const titles: [string, string, string, string[], string][] = [
  ["Dune", "Frank Herbert", "epub", ["Science Fiction"], "#d98c3b"],
  ["Foundation", "Isaac Asimov", "epub", ["Science Fiction"], "#3b82f6"],
  ["The Left Hand of Darkness", "Ursula K. Le Guin", "epub", ["Science Fiction"], "#94a3b8"],
  ["Project Hail Mary", "Andy Weir", "m4b", ["Science Fiction"], "#f59e0b"],
  ["Berserk Vol. 1", "Kentaro Miura", "cbz", ["Manga", "Dark Fantasy"], "#ef4444"],
  ["Saga #1", "Brian K. Vaughan", "cbr", ["Comics", "Space Opera"], "#ec4899"],
  ["The Name of the Wind", "Patrick Rothfuss", "epub", ["Fantasy"], "#b45309"],
  ["Thinking, Fast and Slow", "Daniel Kahneman", "pdf", ["Psychology"], "#22d3ee"],
  ["Neuromancer", "William Gibson", "mobi", ["Cyberpunk", "Science Fiction"], "#10b981"],
  ["Sapiens", "Yuval Noah Harari", "m4b", ["History"], "#e11d48"],
  ["One Piece Vol. 1", "Eiichiro Oda", "cbz", ["Manga", "Adventure"], "#f97316"],
  ["The Hobbit", "J. R. R. Tolkien", "epub", ["Fantasy"], "#65a30d"],
  ["Hyperion", "Dan Simmons", "epub", ["Science Fiction"], "#7c3aed"],
  ["Atomic Habits", "James Clear", "m4b", ["Self-Help"], "#eab308"],
  ["Watchmen", "Alan Moore", "cbz", ["Comics"], "#facc15"],
  ["The Three-Body Problem", "Liu Cixin", "epub", ["Science Fiction"], "#0ea5e9"],
  ["Piranesi", "Susanna Clarke", "epub", ["Fantasy"], "#2dd4bf"],
  ["Educated", "Tara Westover", "fb2", ["Memoir"], "#a3a3a3"],
  ["Akira Vol. 1", "Katsuhiro Otomo", "cbz", ["Manga", "Cyberpunk"], "#dc2626"],
  ["The Martian", "Andy Weir", "epub", ["Science Fiction"], "#ea580c"],
  ["Klara and the Sun", "Kazuo Ishiguro", "epub", ["Literary Fiction"], "#fcd34d"],
  ["Mistborn", "Brandon Sanderson", "m4b", ["Fantasy"], "#6366f1"],
  ["Gideon the Ninth", "Tamsyn Muir", "epub", ["Fantasy", "Science Fiction"], "#a1a1aa"],
  ["Spirited Away Artbook", "Studio Ghibli", "pdf", ["Art"], "#14b8a6"],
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
    publisher: "Mock House",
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
  { id: 1, bookId: 1, fileId: 1, location: "", text: "I must not fear. Fear is the mind-killer.", note: null, color: "yellow", created: now - day, bookTitle: "Dune" },
  { id: 2, bookId: 17, fileId: 17, location: "", text: "The Beauty of the House is immeasurable; its Kindness infinite.", note: null, color: "teal", created: now - day * 2, bookTitle: "Piranesi" },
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
    case "app_paths": return { dataDir: "/mock", coverDir: "/mock/covers" };
    case "get_library": return books;
    case "get_book": {
      const b = books.find((x) => x.id === args.id)!;
      const detail: BookDetail = {
        ...b,
        description: "A sweeping story told across worlds. This is mock data shown when the UI runs outside of the desktop shell.",
        review: null,
        isbn: "9780441013593",
        files: b.formats.map((f, i) => ({
          id: b.id * 10 + i, path: `/Books/${b.title}.${f}`, format: f, size: 2_400_000 + i * 90_000_000,
          fileCount: 1, progress: b.progress, location: null,
          chapters: f === "m4b" ? [{ title: "Opening", start: 0, part: 0 }, { title: "Chapter 1", start: 900, part: 0 }] : null,
          parts: f === "m4b" ? [{ path: "", duration: b.duration ?? 36000, title: b.title }] : null, updated: now,
        })),
        collections: collections.filter((c) => c.bookIds.includes(b.id)).map((c) => c.id),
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
    case "update_book": {
      const b = books.find((x) => x.id === args.id);
      if (b) Object.assign(b, args.patch);
      return null;
    }
    default: return null;
  }
}
