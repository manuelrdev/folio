import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useCallback } from "react";
import { ErrorBoundary } from "../components/common/ErrorBoundary";
import { useLibrary } from "../store/library";
import { useReader } from "../store/reader";

const EpubReader = lazy(() => import("./EpubReader").then((m) => ({ default: m.EpubReader })));
const PdfReader = lazy(() => import("./PdfReader").then((m) => ({ default: m.PdfReader })));
const ComicReader = lazy(() => import("./ComicReader").then((m) => ({ default: m.ComicReader })));
const HtmlReader = lazy(() => import("./HtmlReader").then((m) => ({ default: m.HtmlReader })));

export function ReaderHost() {
  const open = useReader((s) => s.open);
  const close = useReader((s) => s.close);
  const onClose = useCallback(() => {
    close();
    useLibrary.getState().refreshStats();
  }, [close]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key={open.fileId}
          className="fixed inset-0 z-[60]"
          // opacity only: a scale transform would make readers measure a shrunken
          // container while they lay out their first pages
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        >
          <ErrorBoundary
            name={`${open.format} reader`}
            fallback={(error) => (
              <div className="fixed inset-0 flex flex-col items-center justify-center gap-4 bg-canvas p-10 text-center">
                <div className="text-lg font-semibold">This book couldn’t be displayed</div>
                <div className="selectable max-w-xl text-sm text-ink-soft">{error.message}</div>
                <button onClick={onClose} className="btn-accent rounded-xl px-4 py-2 text-sm font-semibold">Back to library</button>
              </div>
            )}
          >
          <Suspense fallback={<div className="fixed inset-0 bg-canvas" />}>
            {open.format === "epub" && <EpubReader open={open} onClose={onClose} />}
            {open.format === "pdf" && <PdfReader open={open} onClose={onClose} />}
            {["cbz", "cbr", "cb7", "imgdir"].includes(open.format) && <ComicReader open={open} onClose={onClose} />}
            {["mobi", "azw3", "azw", "fb2"].includes(open.format) && <HtmlReader open={open} onClose={onClose} />}
          </Suspense>
          </ErrorBoundary>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
