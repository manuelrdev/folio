export type Category = "book" | "comic" | "audio";
export type Status = "unread" | "reading" | "rereading" | "completed";

export interface Palette {
  dominant: string;
  vibrant: string;
  lightVibrant: string;
  darkMuted: string;
  accentSafe: string;
}

export interface Book {
  id: number;
  title: string;
  authors: string[];
  series: string | null;
  seriesIndex: number | null;
  genres: string[];
  formats: string[];
  categories: Category[];
  progress: number;
  status: Status;
  rating: number;
  dateAdded: number;
  lastOpened: number | null;
  finishDate: number | null;
  startDate: number | null;
  cover320: string | null;
  cover640: string | null;
  palette: Palette | null;
  pageCount: number | null;
  duration: number | null;
  publisher: string | null;
  published: string | null;
  language: string | null;
  mangaRtl: boolean;
  primaryFileId: number | null;
}

export interface Chapter {
  title: string;
  start: number;
  part: number;
}
export interface Part {
  path: string;
  duration: number;
  title: string;
}

export interface FileInfo {
  id: number;
  path: string;
  format: string;
  size: number;
  fileCount: number;
  progress: number;
  location: string | null;
  chapters: Chapter[] | null;
  parts: Part[] | null;
  updated: number | null;
}

export interface BookDetail extends Book {
  description: string | null;
  review: string | null;
  isbn: string | null;
  files: FileInfo[];
  collections: number[];
}

export interface Session {
  id: number;
  bookId: number;
  fileId: number | null;
  started: number;
  ended: number;
  seconds: number;
  startProgress: number;
  endProgress: number;
  title?: string;
}

export interface DayActivity {
  day: string;
  seconds: number;
  sessions: number;
  progress: number;
}

export interface Stats {
  activity: DayActivity[];
  hourly: number[];
  finished: [number, number][];
  totalSeconds: number;
  totalSessions: number;
  avgSession: number;
}

export interface Highlight {
  id: number;
  bookId: number;
  fileId: number | null;
  location: string;
  text: string;
  note: string | null;
  color: string;
  created: number;
  bookTitle: string;
}

export interface Bookmark {
  id: number;
  fileId: number | null;
  location: string;
  label: string | null;
  created: number;
}

export interface Collection {
  id: number;
  name: string;
  bookIds: number[];
}

export type RuleField =
  | "status" | "genre" | "author" | "format" | "rating" | "progress" | "title" | "series" | "language" | "added";
export type RuleOp = "is" | "isnot" | "contains" | "gte" | "lte" | "within";

export interface ScopeRule {
  field: RuleField;
  op: RuleOp;
  value: string;
}
export interface ScopeRules {
  match: "all" | "any";
  rules: ScopeRule[];
}
export interface Scope {
  id: number;
  name: string;
  icon: string | null;
  rules: ScopeRules;
}

export interface ScanProgress {
  running: boolean;
  done: number;
  total: number;
  phase: string;
}
