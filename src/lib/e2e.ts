// Debug builds only: drives the UI from a script so readers can be exercised on a
// real WebView without a person clicking. Set FOLIO_E2E to steps separated by ";":
//   open:<bookId>   open a book the way the Read / Listen button does
//   openfmt:<format>[~title text]   open the first book with a file of that format
//   wait:<ms>       pause
//   diag:<label>    log what is actually on screen (sizes, opacity, frames, canvases…)
//   next / prev     turn the page in the open reader;  state: log the reader's own state
//   key:<key>       press a key (e.g. ArrowRight to turn the page)
//   close           close the reader / player
//   route:<name>    navigate (dashboard, settings…)
//   set:<key>=<json>  change a setting
// Output goes to stderr through `frontend_log`.
import { invoke } from "@tauri-apps/api/core";
import { api } from "./api";
import { openBook } from "./open";
import { audioElement, usePlayer } from "../store/player";
import { useReader } from "../store/reader";
import { useRouter, type Route } from "../store/router";
import { useSettings } from "../store/settings";

/** The open reader registers its page controls here (used by the `next` / `prev` steps). */
export const readerControls: { next?: () => unknown; prev?: () => unknown; state?: () => unknown } = {};

const log = (message: string) => invoke("frontend_log", { level: "e2e", message }).catch(() => {});
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function describe(el: Element | null): string {
  if (!el) return "none";
  const h = el as HTMLElement;
  return `${el.tagName.toLowerCase()}${h.id ? "#" + h.id : ""}.${String(h.className).slice(0, 60)}`;
}

function diag(label: string) {
  const W = innerWidth, H = innerHeight;
  const out: Record<string, unknown> = { label, window: `${W}x${H}` };
  const host = document.querySelector(".fixed.inset-0.z-\\[60\\]") as HTMLElement | null;
  if (host) {
    const r = host.getBoundingClientRect();
    out.readerHost = `${Math.round(r.width)}x${Math.round(r.height)} opacity=${getComputedStyle(host).opacity} transform=${getComputedStyle(host).transform}`;
  }
  out.center = describe(document.elementFromPoint(W / 2, H / 2));
  out.iframes = [...document.querySelectorAll("iframe")].map((f) => {
    const r = f.getBoundingClientRect();
    let text = -1;
    try { text = f.contentDocument?.body?.innerText.length ?? -2; } catch { /* cross-origin */ }
    return `${Math.round(r.left)},${Math.round(r.top)} ${Math.round(r.width)}x${Math.round(r.height)} text=${text} vis=${getComputedStyle(f).visibility}`;
  });
  out.canvases = [...document.querySelectorAll("canvas")].map((c) => {
    const r = c.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)} px=${c.width}x${c.height}`;
  });
  out.images = [...document.querySelectorAll("img")].filter((i) => i.closest(".z-\\[60\\]")).map((i) => {
    const r = i.getBoundingClientRect();
    return `${Math.round(r.width)}x${Math.round(r.height)} loaded=${i.complete && i.naturalWidth > 0} op=${getComputedStyle(i).opacity} ${i.src.slice(0, 60)}`;
  });
  const audio = audioElement();
  if (audio) out.audio = `paused=${audio.paused} t=${audio.currentTime.toFixed(1)} dur=${audio.duration} ready=${audio.readyState} err=${audio.error?.code ?? "-"} src=${audio.currentSrc.slice(0, 70)}`;
  const p = usePlayer.getState();
  out.player = p.book ? `book=${p.book.id} playing=${p.playing} pos=${p.position.toFixed(1)}/${p.total} expanded=${p.expanded}` : "none";
  out.readerText = (host?.innerText ?? "").replace(/\s+/g, " ").slice(0, 160);
  log(JSON.stringify(out));
}

export async function runE2E() {
  const script = await invoke<string | null>("e2e_script").catch(() => null);
  if (!script) return;
  await wait(1500);
  for (const step of script.split(";").map((s) => s.trim()).filter(Boolean)) {
    const [cmd, ...rest] = step.split(":");
    const arg = rest.join(":");
    log(`step ${step}`);
    try {
      if (cmd === "open") {
        const book = await api.getBook(Number(arg));
        await openBook(book, { prefer: book.files.some((f) => f.format !== "m4b") ? "read" : "audio" });
      } else if (cmd === "openfmt") {
        // first book with a file of this format (optionally one whose title contains `~text`)
        const [fmt, needle] = arg.split("~");
        const books = await api.getLibrary();
        const b = books.find((x) => x.formats.includes(fmt) && (!needle || x.title.includes(needle)));
        if (!b) throw new Error(`no ${fmt} book${needle ? ` matching ${needle}` : ""}`);
        const detail = await api.getBook(b.id);
        const file = detail.files.find((f) => f.format === fmt);
        await openBook(detail, { fileId: file?.id });
      } else if (cmd === "wait") await wait(Number(arg));
      else if (cmd === "diag") diag(arg);
      else if (cmd === "close") {
        useReader.getState().close();
        usePlayer.getState().setExpanded(false);
      } else if (cmd === "expand") usePlayer.getState().setExpanded(true);
      else if (cmd === "next") await readerControls.next?.();
      else if (cmd === "prev") await readerControls.prev?.();
      else if (cmd === "state") log(JSON.stringify(readerControls.state?.() ?? null));
      else if (cmd === "key") {
        for (const type of ["keydown", "keyup"]) window.dispatchEvent(new KeyboardEvent(type, { key: arg, bubbles: true }));
      }
      else if (cmd === "probe") {
        // probe:<absolute path>  -> can the WebView play this file, via asset:// and via a blob?
        const { fileSrc, mediaSrc } = await import("./platform");
        const tryUrl = (url: string) =>
          new Promise<string>((res) => {
            const a = new Audio();
            const done = (r: string) => { a.removeAttribute("src"); a.load(); res(r); };
            a.oncanplay = () => done(`ok dur=${a.duration.toFixed(1)}`);
            a.onerror = () => done(`err=${a.error?.code} ${a.error?.message ?? ""}`);
            setTimeout(() => done(`timeout ready=${a.readyState}`), 8000);
            a.src = url;
          });
        const url = fileSrc(arg) ?? "";
        let blob = "-";
        try { blob = await tryUrl(URL.createObjectURL(await (await fetch(url)).blob())); } catch (e) { blob = `fetch failed ${e}`; }
        log(`probe ${arg.split("/").pop()} asset=${await tryUrl(url)} media=${await tryUrl(mediaSrc(arg) ?? "")} blob=${blob} canPlay(mp4)=${new Audio().canPlayType("audio/mp4")}`);
      } else if (cmd === "invoke") {
        // invoke:<command> <json args>  — call a backend command the UI uses
        const sp = arg.indexOf(" ");
        log(`invoke ${arg.slice(0, sp)} -> ${JSON.stringify(await invoke(arg.slice(0, sp), JSON.parse(arg.slice(sp + 1))))}`);
      } else if (cmd === "route") {
        // route:dashboard · route:explore/genres · route:filter/series/Harry Potter
        const [name, kind, ...value] = arg.split("/");
        useRouter.getState().go({ name, kind, value: value.join("/") } as Route);
      }
      else if (cmd === "set") {
        const [k, v] = arg.split("=");
        useSettings.getState().set(k as "ecoMode", JSON.parse(v));
      } else log(`unknown step ${step}`);
    } catch (e) {
      log(`step ${step} failed: ${e}`);
    }
  }
  log("done");
}
