// Browser-preview only (never runs inside the desktop app): lets docs screenshots
// deep-link to a screen, e.g. http://localhost:1420/#/book/4 or #/player/4.
import { api } from "./api";
import { usePlayer } from "../store/player";
import { useRouter, type Route } from "../store/router";
import { useSettings } from "../store/settings";

export async function applyPreviewRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  if (!parts.length) return;
  const [name, arg] = parts;
  const go = (r: Route) => useRouter.getState().replace(r);
  if (name === "book") go({ name: "book", id: Number(arg) });
  else if (name === "library") go({ name: "library", kind: (arg as "book") ?? "book" });
  else if (name === "explore") go({ name: "explore", kind: (arg as "authors") ?? "authors" });
  else if (["stats", "history", "achievements", "settings"].includes(name)) go({ name } as Route);
  else if (name === "backdrop") useSettings.setState({ backdrop: arg as "aurora" });
  else if (name === "pdf") {
    const { useReader } = await import("../store/reader");
    useReader.getState().show({ bookId: 1, fileId: 10, format: "pdf", path: arg ? decodeURIComponent(arg) : "/sample.pdf", location: "1", progress: 0 });
  } else if (name === "player") {
    const book = await api.getBook(Number(arg ?? 4));
    await usePlayer.getState().load(book, book.files[0].id, false);
    usePlayer.getState().setExpanded(true);
  }
}
