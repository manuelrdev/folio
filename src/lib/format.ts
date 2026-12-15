export function fmtDuration(sec: number | null | undefined, short = false): string {
  if (!sec || sec <= 0) return short ? "0m" : "0 min";
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (h > 0) return short ? `${h}h ${m}m` : `${h} hr ${m} min`;
  if (m > 0) return short ? `${m}m` : `${m} min`;
  return `${Math.round(sec)}s`;
}

export function fmtClock(sec: number): string {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const mm = String(m).padStart(h ? 2 : 1, "0");
  const ss = String(s).padStart(2, "0");
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function fmtBytes(n: number | null | undefined): string {
  if (!n) return "—";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0;
  let v = n;
  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

export function fmtDate(ms: number | null | undefined): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

export function relTime(ms: number): string {
  const diff = Date.now() - ms;
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: "auto" });
  const min = Math.round(diff / 60000);
  if (min < 1) return "just now";
  if (min < 60) return rtf.format(-min, "minute");
  const hr = Math.round(min / 60);
  if (hr < 24) return rtf.format(-hr, "hour");
  const d = Math.round(hr / 24);
  if (d < 30) return rtf.format(-d, "day");
  const mo = Math.round(d / 30);
  if (mo < 12) return rtf.format(-mo, "month");
  return rtf.format(-Math.round(mo / 12), "year");
}

export function pct(p: number): string {
  return `${Math.round(p * 100)}%`;
}

export function dayKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export const FORMAT_LABEL: Record<string, string> = {
  epub: "EPUB", pdf: "PDF", mobi: "MOBI", azw3: "AZW3", azw: "AZW", fb2: "FB2",
  cbz: "CBZ", cbr: "CBR", cb7: "CB7", imgdir: "IMG",
  m4b: "M4B", mp3: "MP3", m4a: "M4A", opus: "OPUS", ogg: "OGG", flac: "FLAC", audiodir: "AUDIO",
};
export const fmtLabel = (f: string) => FORMAT_LABEL[f] ?? f.toUpperCase();

export const isAudioFormat = (f: string) => ["m4b", "mp3", "m4a", "opus", "ogg", "flac", "audiodir"].includes(f);
export const isComicFormat = (f: string) => ["cbz", "cbr", "cb7", "imgdir"].includes(f);
