import { convertFileSrc, invoke } from "@tauri-apps/api/core";

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
export const isWindows = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);
export const isMac = typeof navigator !== "undefined" && /Mac OS X|Macintosh/i.test(navigator.userAgent);
export const isLinux = !isWindows && !isMac && typeof navigator !== "undefined" && /Linux|X11|BSD/i.test(navigator.userAgent);

/** `<html data-platform>` lets CSS adapt, e.g. WebKitGTK skips the costly backdrop blur. */
if (typeof document !== "undefined") {
  document.documentElement.dataset.platform = isWindows ? "windows" : isMac ? "mac" : isLinux ? "linux" : "other";
}

/** URL for a local file served through Tauri's asset protocol. */
export function fileSrc(path: string | null | undefined): string | undefined {
  if (!path) return undefined;
  if (!isTauri) return path; // browser preview: mock data uses plain URLs
  return convertFileSrc(path);
}

let mediaBase: string | null = null;
/**
 * Linux: WebKitGTK can't play audio from `asset://`, so the app serves it from a
 * loopback HTTP server. Call once at startup; afterwards `mediaSrc` is synchronous.
 */
export async function initMediaSrc() {
  if (!isTauri || !isLinux) return;
  mediaBase = await invoke<string | null>("media_base_url").catch(() => null);
}

/** URL the <audio> element can play: the asset protocol, or the Linux audio server. */
export function mediaSrc(path: string): string | undefined {
  return mediaBase ? `${mediaBase}${encodeURIComponent(path)}` : fileSrc(path);
}

/** URL for a comic page served by the Rust page server (with prefetching). */
export function pageSrc(fileId: number, index: number): string {
  if (!isTauri) return `https://picsum.photos/seed/${fileId}-${index}/900/1350`;
  return isWindows
    ? `http://folio.localhost/page/${fileId}/${index}`
    : `folio://localhost/page/${fileId}/${index}`;
}

export const modKey = isMac ? "⌘" : "Ctrl";
