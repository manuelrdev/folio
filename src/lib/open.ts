import { api } from "./api";
import { isAudioFormat } from "./format";
import type { Book, BookDetail } from "./types";
import { usePlayer } from "../store/player";
import { useReader } from "../store/reader";

/** Open a book in the right reader, or start the audiobook player. */
export async function openBook(book: Book | BookDetail, opts: { prefer?: "audio" | "read"; fileId?: number } = {}) {
  const detail = "files" in book ? book : await api.getBook(book.id);
  let file = opts.fileId != null ? detail.files.find((f) => f.id === opts.fileId) : undefined;
  if (!file) {
    const audio = detail.files.filter((f) => isAudioFormat(f.format));
    const read = detail.files.filter((f) => !isAudioFormat(f.format));
    const byRecent = (a: { updated: number | null }, b: { updated: number | null }) => (b.updated ?? 0) - (a.updated ?? 0);
    if (opts.prefer === "audio" && audio.length) file = audio.sort(byRecent)[0];
    else if (opts.prefer === "read" && read.length) file = read.sort(byRecent)[0];
    else file = [...detail.files].sort(byRecent)[0];
  }
  if (!file) return;
  if (isAudioFormat(file.format)) {
    await usePlayer.getState().load(detail, file.id, true);
    return;
  }
  api.touchBook(detail.id).catch(() => {});
  useReader.getState().show({
    bookId: detail.id,
    fileId: file.id,
    format: file.format,
    path: file.path,
    location: file.location,
    progress: file.progress,
  });
}

export function primaryAction(book: Book): "listen" | "read" {
  return book.categories.length === 1 && book.categories[0] === "audio" ? "listen" : "read";
}
