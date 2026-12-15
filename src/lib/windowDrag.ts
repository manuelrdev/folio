import { isTauri } from "./platform";

/** Anything the user can interact with must never start a window drag. */
const INTERACTIVE = "button, a, input, textarea, select, label, [role=button], [role=tab], [data-no-drag], [contenteditable=true]";

async function win() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

/**
 * Props for a custom titlebar area: drag to move the window, double-click to
 * zoom/restore it like a native title bar. Clicks on controls are ignored.
 * (CSS `app-region: drag` has no effect in Tauri's WKWebView / WebView2.)
 */
export const titlebarProps = {
  "data-titlebar": true,
  onMouseDown: (e: React.MouseEvent) => {
    if (!isTauri || e.button !== 0 || e.detail > 1) return;
    if ((e.target as HTMLElement).closest(INTERACTIVE)) return;
    win().then((w) => w.startDragging()).catch(() => {});
  },
  onDoubleClick: (e: React.MouseEvent) => {
    if (!isTauri || (e.target as HTMLElement).closest(INTERACTIVE)) return;
    win().then((w) => w.toggleMaximize()).catch(() => {});
  },
};
