import { api } from "./api";
import { isTauri } from "./platform";
import { useUI } from "../store/ui";

export async function addFolderViaDialog() {
  if (!isTauri) {
    useUI.getState().showToast("Folder picking is available in the desktop app");
    return;
  }
  const { open } = await import("@tauri-apps/plugin-dialog");
  const dir = await open({ directory: true, multiple: false, title: "Choose a library folder" });
  if (typeof dir === "string") {
    await api.addLibraryFolder(dir);
    useUI.getState().showToast("Folder added — scanning…");
  }
}
