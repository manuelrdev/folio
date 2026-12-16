import { dayKey } from "./format";
import type { Book, DayActivity, Stats } from "./types";

export function streaks(activity: DayActivity[]): { current: number; best: number; last7: boolean[] } {
  const days = new Set(activity.filter((a) => a.seconds >= 60).map((a) => a.day));
  const today = new Date();
  const last7: boolean[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    last7.push(days.has(dayKey(d)));
  }
  // current streak: allow today to be empty (streak continues from yesterday)
  let current = 0;
  const d = new Date(today);
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(dayKey(d))) {
    current++;
    d.setDate(d.getDate() - 1);
  }
  let best = 0;
  let run = 0;
  let prev: Date | null = null;
  for (const k of [...days].sort()) {
    const cur = new Date(k + "T12:00:00");
    if (prev && Math.round((cur.getTime() - prev.getTime()) / 86400000) === 1) run++;
    else run = 1;
    best = Math.max(best, run);
    prev = cur;
  }
  return { current, best: Math.max(best, current), last7 };
}

export interface DnaTrait {
  key: string;
  label: string;
  value: number; // 0..1
  color: string;
  hint: string;
}

/** Derive a "Reading DNA" profile from library & activity. */
export function readingDna(books: Book[], stats: Stats | null): { archetype: string; traits: DnaTrait[] } {
  const started = books.filter((b) => b.progress > 0);
  const pages = started.map((b) => b.pageCount ?? (b.duration ? b.duration / 120 : 250));
  // nothing started yet: no length signal (don't invent an average book)
  const avgLen = pages.length ? pages.reduce((a, b) => a + b, 0) / pages.length : 0;
  const length = Math.min(1, avgLen / 600);

  const genreSet = new Set(started.flatMap((b) => b.genres.map((g) => g.toLowerCase())));
  const variety = Math.min(1, genreSet.size / 10);

  const act = stats?.activity ?? [];
  const last30 = act.filter((a) => Date.now() - new Date(a.day + "T12:00:00").getTime() < 30 * 86400000);
  const rhythm = Math.min(1, last30.length / 24);

  const hourly = stats?.hourly ?? [];
  const total = hourly.reduce((a, b) => a + b, 0) || 1;
  const night = (hourly.slice(20).reduce((a, b) => a + b, 0) + hourly.slice(0, 4).reduce((a, b) => a + b, 0)) / total;
  const time = night; // 0 = early bird, 1 = night owl

  const avgSession = stats?.avgSession ?? 0;
  const progressPerHour =
    stats && stats.totalSeconds > 0
      ? act.reduce((a, b) => a + b.progress, 0) / (stats.totalSeconds / 3600)
      : 0;
  const speed = Math.min(1, progressPerHour / 0.15 || avgSession / 3600);

  const traits: DnaTrait[] = [
    { key: "length", label: "Length", value: length, color: "#f59e0b", hint: length > 0.55 ? "Epic tomes" : "Bite-sized reads" },
    { key: "variety", label: "Variety", value: variety, color: "#a78bfa", hint: variety > 0.5 ? "Genre hopper" : "Genre loyalist" },
    { key: "rhythm", label: "Rhythm", value: rhythm, color: "#10d9a8", hint: rhythm > 0.5 ? "Disciplined" : "Spontaneous" },
    { key: "time", label: "Time", value: time, color: "#60a5fa", hint: time > 0.45 ? "Night owl" : "Daylight reader" },
    { key: "speed", label: "Speed", value: speed, color: "#f472b6", hint: speed > 0.5 ? "Swift" : "Savouring" },
  ];
  if (!started.length && !act.length) return { archetype: "Still forming — start a book", traits };
  const adjective = rhythm > 0.5 ? "Disciplined" : time > 0.45 ? "Nocturnal" : speed > 0.6 ? "Voracious" : "Curious";
  const noun = variety > 0.5 ? "Genre Hopper" : length > 0.55 ? "Epic Devourer" : speed > 0.6 ? "Page Sprinter" : "Story Seeker";
  return { archetype: `${adjective} ${noun}`, traits };
}

export interface Achievement {
  id: string;
  title: string;
  description: string;
  icon: string;
  progress: number; // 0..1
  unlocked: boolean;
}

export function achievements(books: Book[], stats: Stats | null, highlights: number): Achievement[] {
  const finished = books.filter((b) => b.status === "completed").length;
  const audio = books.filter((b) => b.status === "completed" && b.categories.includes("audio")).length;
  const comics = books.filter((b) => b.status === "completed" && b.categories.includes("comic")).length;
  const hours = (stats?.totalSeconds ?? 0) / 3600;
  const { best } = streaks(stats?.activity ?? []);
  const genres = new Set(books.filter((b) => b.status === "completed").flatMap((b) => b.genres)).size;
  const night = (stats?.hourly ?? []).slice(0, 4).reduce((a, b) => a + b, 0) > 3600;
  const mk = (id: string, title: string, description: string, icon: string, value: number, target: number): Achievement => ({
    id, title, description, icon, progress: Math.min(1, value / target), unlocked: value >= target,
  });
  return [
    mk("first", "First Chapter", "Finish your first book", "book-open", finished, 1),
    mk("ten", "Shelf Builder", "Finish 10 books", "library", finished, 10),
    mk("fifty", "Bibliophile", "Finish 50 books", "crown", finished, 50),
    mk("streak7", "Week of Pages", "Read 7 days in a row", "flame", best, 7),
    mk("streak30", "Habit Formed", "Read 30 days in a row", "flame", best, 30),
    mk("hours10", "Ten Hour Club", "Spend 10 hours reading", "clock", hours, 10),
    mk("hours100", "Centurion", "Spend 100 hours reading", "hourglass", hours, 100),
    mk("audio", "Good Listener", "Finish 3 audiobooks", "headphones", audio, 3),
    mk("comics", "Panel Hopper", "Finish 10 comics or manga", "layers", comics, 10),
    mk("genres", "Explorer", "Finish books in 5 different genres", "compass", genres, 5),
    mk("highlights", "Annotator", "Save 25 highlights", "highlighter", highlights, 25),
    mk("night", "Night Owl", "Read for an hour after midnight", "moon", night ? 1 : 0, 1),
  ];
}

export function finishedInYear(stats: Stats | null, year = new Date().getFullYear()): number {
  return (stats?.finished ?? []).filter(([, t]) => new Date(t).getFullYear() === year).length;
}
export function finishedInMonth(stats: Stats | null, d = new Date()): number {
  return (stats?.finished ?? []).filter(([, t]) => {
    const x = new Date(t);
    return x.getFullYear() === d.getFullYear() && x.getMonth() === d.getMonth();
  }).length;
}
