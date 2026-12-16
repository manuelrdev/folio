import { queueMissingPdfCovers } from "./lib/pdfCovers";
import { useEnrich } from "./store/enrich";
import type { Book } from "./lib/types";
import { titlebarProps } from "./lib/windowDrag";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { useEffect, useState } from "react";
import { AmbientBackdrop } from "./components/backdrop/AmbientBackdrop";
import { ScrollContext } from "./components/common/ScrollContext";
import { AudioPlayer } from "./components/shell/AudioPlayer";
import { CommandPalette } from "./components/shell/CommandPalette";
import { CollectionEditor, ScopeEditor } from "./components/shell/Editors";
import { Sidebar } from "./components/shell/Sidebar";
import { UpdateModal } from "./components/shell/UpdateModal";
import { isTauri } from "./lib/platform";
import type { ScanProgress } from "./lib/types";
import { AchievementsPage } from "./pages/AchievementsPage";
import { BookDetail } from "./pages/BookDetail";
import { Dashboard } from "./pages/Dashboard";
import { ExplorePage } from "./pages/ExplorePage";
import { HistoryPage } from "./pages/HistoryPage";
import { LibraryPage } from "./pages/LibraryPage";
import { SettingsPage } from "./pages/SettingsPage";
import { StatsPage } from "./pages/StatsPage";
import { ReaderHost } from "./readers/ReaderHost";
import { useActivity } from "./store/activity";
import { queueBookUpdate, scheduleLibraryRefresh, useLibrary } from "./store/library";
import { usePlayer } from "./store/player";
import { useReader } from "./store/reader";
import { routeKey, useRouter, type Route } from "./store/router";
import { useSettings } from "./store/settings";
import { applyThemeVars, useTheme } from "./store/theme";
import { useUI } from "./store/ui";
import { useUpdater } from "./store/updater";

function Page({ route }: { route: Route }) {
  switch (route.name) {
    case "dashboard": return <Dashboard />;
    case "library":
    case "scope":
    case "collection":
    case "filter": return <LibraryPage route={route} />;
    case "explore": return <ExplorePage kind={route.kind} />;
    case "book": return <BookDetail id={route.id} initialTab={route.tab} />;
    case "stats": return <StatsPage />;
    case "history": return <HistoryPage />;
    case "achievements": return <AchievementsPage />;
    case "settings": return <SettingsPage />;
  }
}

export default function App() {
  const route = useRouter((s) => s.route);
  const palette = useTheme((s) => s.palette);
  const accent = useSettings((s) => s.accent);
  const settingsLoaded = useSettings((s) => s.loaded);
  const hasPlayer = usePlayer((s) => !!s.book);
  const readerOpen = useReader((s) => !!s.open);
  const toast = useUI((s) => s.toast);
  const eco = useSettings((s) => s.ecoMode);
  const [scrollEl, setScrollEl] = useState<HTMLElement | null>(null);

  // boot
  useEffect(() => {
    useSettings.getState().load();
    useLibrary.getState().load();
    useUpdater.getState().init();
    if (!isTauri) import("./lib/previewRoute").then((m) => setTimeout(m.applyPreviewRoute, 300));
    else import("./lib/e2e").then((m) => m.runE2E());
  }, []);

  // render page-1 covers for PDFs that have none, in the background
  const books = useLibrary((s) => s.books);
  useEffect(() => {
    const t = setTimeout(() => queueMissingPdfCovers(books), 1500);
    return () => clearTimeout(t);
  }, [books]);

  // optional automatic update check on startup
  useEffect(() => {
    if (!settingsLoaded || !useSettings.getState().autoUpdate) return;
    const t = setTimeout(() => useUpdater.getState().check(false), 4000);
    return () => clearTimeout(t);
  }, [settingsLoaded]);

  // backend events + window activity
  useEffect(() => {
    const cleanups: (() => void)[] = [];
    const vis = () => useActivity.getState().setVisible(document.visibilityState === "visible");
    const focus = () => useActivity.getState().setFocused(true);
    const blur = () => useActivity.getState().setFocused(false);
    document.addEventListener("visibilitychange", vis);
    window.addEventListener("focus", focus);
    window.addEventListener("blur", blur);
    cleanups.push(() => {
      document.removeEventListener("visibilitychange", vis);
      window.removeEventListener("focus", focus);
      window.removeEventListener("blur", blur);
    });
    if (isTauri) {
      (async () => {
        const { listen } = await import("@tauri-apps/api/event");
        const { getCurrentWindow } = await import("@tauri-apps/api/window");
        const win = getCurrentWindow();
        cleanups.push(await listen("library-changed", () => scheduleLibraryRefresh()));
        // one book finished enriching (cover / metadata): update it in place, live
        cleanups.push(await listen<Book>("book:updated", (e) => queueBookUpdate(e.payload)));
        cleanups.push(await listen<{ done: number; total: number; current: string | null }>("enrich-progress", (e) =>
          useEnrich.getState().setMeta(e.payload.total && e.payload.current ? e.payload : { done: 0, total: 0, current: null })));
        cleanups.push(await listen<ScanProgress>("scan-progress", (e) => {
          useLibrary.setState({ scan: e.payload });
          if (!e.payload.running) {
            useLibrary.getState().refreshBooks();
            useLibrary.getState().refreshStats();
          }
        }));
        cleanups.push(await win.onFocusChanged(({ payload }) => useActivity.getState().setFocused(payload)));
        cleanups.push(await win.onResized(async () => useActivity.getState().setVisible(!(await win.isMinimized()))));
      })();
    }
    return () => cleanups.forEach((c) => c());
  }, []);

  // Eco Mode also drops the translucency blur (see index.css)
  useEffect(() => {
    if (eco) document.documentElement.dataset.eco = "";
    else delete document.documentElement.dataset.eco;
  }, [eco]);

  // adaptive theme: morph CSS variables whenever the focused palette changes
  useEffect(() => {
    applyThemeVars(palette);
  }, [palette, accent]);

  // refresh stats when returning to the dashboard
  useEffect(() => {
    if (route.name === "dashboard") useLibrary.getState().refreshStats();
  }, [route]);

  const intensity = route.name === "dashboard" ? 1 : route.name === "book" ? 0.7 : 0.35;

  return (
    <MotionConfig reducedMotion="user">
    <div className="flex h-full w-full flex-col" data-reader-open={readerOpen || undefined}>
      <AmbientBackdrop intensity={intensity} />
      <div className="flex min-h-0 flex-1">
        <Sidebar />
        <main ref={setScrollEl} className="relative min-w-0 flex-1 overflow-y-auto overflow-x-hidden">
          <div {...titlebarProps} className="absolute inset-x-0 top-0 z-0 h-10" />
          <ScrollContext.Provider value={scrollEl}>
            {/* quick fade-out, then the new page rises in; scroll resets between the two
                so the outgoing page never jumps */}
            <AnimatePresence mode="wait" initial={false} onExitComplete={() => scrollEl?.scrollTo({ top: 0 })}>
              <motion.div
                key={routeKey(route)}
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.28, ease: [0.22, 1, 0.36, 1] } }}
                exit={{ opacity: 0, transition: { duration: 0.1, ease: "easeIn" } }}
                className="relative z-[1] min-h-full"
              >
                <Page route={route} />
              </motion.div>
            </AnimatePresence>
          </ScrollContext.Provider>
        </main>
      </div>
      {hasPlayer && <AudioPlayer />}

      <CommandPalette />
      <UpdateModal />
      <ScopeEditor />
      <CollectionEditor />
      <ReaderHost />
      <AnimatePresence>
        {toast && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 16 }}
            className="glass-strong fixed bottom-24 left-1/2 z-[100] -translate-x-1/2 rounded-xl px-4 py-2.5 text-sm shadow-2xl"
          >
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
