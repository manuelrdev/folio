import { invoke } from "@tauri-apps/api/core";
import { isTauri } from "./platform";

/** Report an error to the console and, in the desktop app, to the process's stderr. */
export function reportError(where: string, err: unknown) {
  const e = err instanceof Error ? err : new Error(typeof err === "string" ? err : JSON.stringify(err));
  const message = `${where}: ${e.message}${e.stack ? `\n${e.stack}` : ""}`;
  console.error(message);
  if (isTauri) {
    invoke("frontend_log", { level: "error", message }).catch(() => {});
  }
}

/** Catch everything that would otherwise fail silently. Call once at startup. */
export function installGlobalErrorHandlers() {
  window.addEventListener("error", (e) => reportError("uncaught", e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportError("unhandled rejection", e.reason));
}
