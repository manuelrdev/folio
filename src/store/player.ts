import { create } from "zustand";
import { api } from "../lib/api";
import { fileSrc, isLinux } from "../lib/platform";
import type { BookDetail, Chapter, Part } from "../lib/types";
import { useSettings } from "./settings";
import { useLibrary } from "./library";

type Sleep = { kind: "time"; endsAt: number } | { kind: "chapter"; chapter: number } | null;

interface PlayerState {
  book: BookDetail | null;
  fileId: number | null;
  parts: Part[];
  chapters: Chapter[];
  partIndex: number;
  position: number; // seconds across the whole book
  total: number;
  playing: boolean;
  rate: number;
  sleep: Sleep;
  expanded: boolean;
  buffering: boolean;
  load: (book: BookDetail, fileId: number, autoplay?: boolean) => Promise<void>;
  toggle: () => void;
  play: () => void;
  pause: () => void;
  seek: (sec: number) => void;
  skip: (delta: number) => void;
  setRate: (r: number) => void;
  chapterIndex: () => number;
  gotoChapter: (i: number) => void;
  setSleep: (s: "chapter" | number | null) => void;
  setExpanded: (v: boolean) => void;
  close: () => void;
}

let audio: HTMLAudioElement | null = null;
/** the shared <audio> element (diagnostics) */
export const audioElement = () => audio;
let sessionId: number | null = null;
let listened = 0;
let lastTick = 0;
let saveTimer: ReturnType<typeof setInterval> | null = null;

function el(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    (audio as HTMLAudioElement & { preservesPitch: boolean }).preservesPitch = true;
    (audio as unknown as { webkitPreservesPitch: boolean }).webkitPreservesPitch = true;
    audio.addEventListener("timeupdate", onTime);
    audio.addEventListener("ended", onEnded);
    audio.addEventListener("play", () => usePlayer.setState({ playing: true }));
    audio.addEventListener("pause", () => usePlayer.setState({ playing: false }));
    audio.addEventListener("waiting", () => usePlayer.setState({ buffering: true }));
    audio.addEventListener("playing", () => usePlayer.setState({ buffering: false }));
    audio.addEventListener("loadedmetadata", () => {
      const s = usePlayer.getState();
      const parts = [...s.parts];
      const p = parts[s.partIndex];
      if (p && (!p.duration || Math.abs(p.duration - audio!.duration) > 2) && isFinite(audio!.duration)) {
        parts[s.partIndex] = { ...p, duration: audio!.duration };
        usePlayer.setState({ parts, total: parts.reduce((a, b) => a + b.duration, 0) });
      }
    });
  }
  return audio;
}

function partOffset(parts: Part[], idx: number) {
  let t = 0;
  for (let i = 0; i < idx; i++) t += parts[i].duration || 0;
  return t;
}

function onTime() {
  const s = usePlayer.getState();
  if (!audio) return;
  const position = partOffset(s.parts, s.partIndex) + audio.currentTime;
  const now = performance.now();
  if (s.playing && lastTick) listened += Math.min(5, (now - lastTick) / 1000);
  lastTick = now;
  usePlayer.setState({ position });

  // sleep timer
  const sl = s.sleep;
  if (sl?.kind === "time" && Date.now() >= sl.endsAt) {
    s.pause();
    usePlayer.setState({ sleep: null });
  } else if (sl?.kind === "chapter" && s.chapterIndex() !== sl.chapter) {
    s.pause();
    usePlayer.setState({ sleep: null });
  }
  if ("mediaSession" in navigator && s.total > 0 && isFinite(position)) {
    try {
      navigator.mediaSession.setPositionState({ duration: s.total, position: Math.min(position, s.total), playbackRate: s.rate });
    } catch { /* ignore */ }
  }
}

function onEnded() {
  const s = usePlayer.getState();
  if (s.partIndex < s.parts.length - 1) {
    loadPart(s.partIndex + 1, 0, true);
  } else {
    usePlayer.setState({ playing: false });
    persist(true);
  }
}

function loadPart(idx: number, offset: number, autoplay: boolean) {
  const s = usePlayer.getState();
  const a = el();
  const part = s.parts[idx];
  if (!part) return;
  usePlayer.setState({ partIndex: idx });
  const src = isLinux
    ? `file://${part.path.split("/").map(encodeURIComponent).join("/")}`
    : fileSrc(part.path)!;
  if (a.src !== src) {
    a.src = src;
    a.load();
  }
  const apply = () => {
    a.currentTime = offset;
    a.playbackRate = usePlayer.getState().rate;
    if (autoplay) a.play().catch(() => {});
  };
  if (a.readyState >= 1) apply();
  else a.addEventListener("loadedmetadata", apply, { once: true });
}

async function persist(final = false) {
  const s = usePlayer.getState();
  if (!s.book || s.fileId == null || s.total <= 0) return;
  const progress = final && s.position >= s.total - 1 ? 1 : s.position / s.total;
  const loc = JSON.stringify({ t: s.position });
  api.saveProgress(s.fileId, progress, loc).catch(() => {});
  useLibrary.getState().patchBook(s.book.id, { progress });
  if (sessionId != null) api.updateSession(sessionId, Math.round(listened), progress).catch(() => {});
}

function setupMediaSession() {
  if (!("mediaSession" in navigator)) return;
  const s = usePlayer.getState();
  if (!s.book) return;
  const art = s.book.cover640 ? [{ src: fileSrc(s.book.cover640)!, sizes: "640x960", type: "image/webp" }] : [];
  navigator.mediaSession.metadata = new MediaMetadata({
    title: s.book.title,
    artist: s.book.authors.join(", "),
    album: s.book.series ?? s.book.title,
    artwork: art,
  });
  const ms = navigator.mediaSession;
  ms.setActionHandler("play", () => usePlayer.getState().play());
  ms.setActionHandler("pause", () => usePlayer.getState().pause());
  ms.setActionHandler("seekbackward", (d) => usePlayer.getState().skip(-(d.seekOffset ?? 15)));
  ms.setActionHandler("seekforward", (d) => usePlayer.getState().skip(d.seekOffset ?? 30));
  ms.setActionHandler("previoustrack", () => {
    const st = usePlayer.getState();
    st.gotoChapter(Math.max(0, st.chapterIndex() - 1));
  });
  ms.setActionHandler("nexttrack", () => {
    const st = usePlayer.getState();
    st.gotoChapter(st.chapterIndex() + 1);
  });
  try {
    ms.setActionHandler("seekto", (d) => d.seekTime != null && usePlayer.getState().seek(d.seekTime));
  } catch { /* unsupported */ }
}

export const usePlayer = create<PlayerState>((set, get) => ({
  book: null,
  fileId: null,
  parts: [],
  chapters: [],
  partIndex: 0,
  position: 0,
  total: 0,
  playing: false,
  rate: 1,
  sleep: null,
  expanded: false,
  buffering: false,

  load: async (book, fileId, autoplay = true) => {
    const file = book.files.find((f) => f.id === fileId);
    if (!file) return;
    if (get().book) await persist();
    const parts: Part[] = file.parts?.length ? file.parts : [{ path: file.path, duration: book.duration ?? 0, title: book.title }];
    let chapters = file.chapters?.length ? file.chapters : [];
    if (!chapters.length) chapters = [{ title: book.title, start: 0, part: 0 }];
    const total = parts.reduce((a, b) => a + (b.duration || 0), 0) || book.duration || 0;
    let start = 0;
    try {
      start = file.location ? JSON.parse(file.location).t ?? 0 : (file.progress || 0) * total;
    } catch { /* ignore */ }
    if (file.progress >= 0.995) start = 0;
    const rate = useSettings.getState().playbackRate || 1;
    set({ book, fileId, parts, chapters, total, position: start, rate, sleep: null });
    // locate part for start
    let idx = 0;
    let acc = 0;
    while (idx < parts.length - 1 && acc + (parts[idx].duration || 0) <= start) {
      acc += parts[idx].duration || 0;
      idx++;
    }
    loadPart(idx, start - acc, autoplay);
    setupMediaSession();
    listened = 0;
    lastTick = 0;
    sessionId = await api.startSession(book.id, fileId, file.progress).catch(() => null);
    api.touchBook(book.id).catch(() => {});
    if (saveTimer) clearInterval(saveTimer);
    saveTimer = setInterval(() => {
      if (get().playing) persist();
    }, 15000);
  },
  toggle: () => (get().playing ? get().pause() : get().play()),
  play: () => {
    lastTick = performance.now();
    el().play().catch(() => {});
  },
  pause: () => {
    el().pause();
    lastTick = 0;
    persist();
  },
  seek: (sec) => {
    const { parts, total } = get();
    sec = Math.max(0, Math.min(sec, total - 0.5));
    let idx = 0;
    let acc = 0;
    while (idx < parts.length - 1 && acc + (parts[idx].duration || 0) <= sec) {
      acc += parts[idx].duration || 0;
      idx++;
    }
    if (idx !== get().partIndex) loadPart(idx, sec - acc, get().playing);
    else el().currentTime = sec - acc;
    set({ position: sec });
  },
  skip: (delta) => get().seek(get().position + delta),
  setRate: (rate) => {
    el().playbackRate = rate;
    set({ rate });
    useSettings.getState().set("playbackRate", rate);
  },
  chapterIndex: () => {
    const { chapters, position } = get();
    let i = 0;
    for (let k = 0; k < chapters.length; k++) if (chapters[k].start <= position + 0.5) i = k;
    return i;
  },
  gotoChapter: (i) => {
    const ch = get().chapters[i];
    if (ch) get().seek(ch.start);
  },
  setSleep: (s) => {
    if (s === null) set({ sleep: null });
    else if (s === "chapter") set({ sleep: { kind: "chapter", chapter: get().chapterIndex() } });
    else set({ sleep: { kind: "time", endsAt: Date.now() + s * 60000 } });
  },
  setExpanded: (expanded) => set({ expanded }),
  close: () => {
    persist();
    el().pause();
    el().removeAttribute("src");
    if (saveTimer) clearInterval(saveTimer);
    sessionId = null;
    set({ book: null, fileId: null, parts: [], chapters: [], playing: false, expanded: false });
    if ("mediaSession" in navigator) navigator.mediaSession.metadata = null;
  },
}));

window.addEventListener("beforeunload", () => {
  persist();
});
