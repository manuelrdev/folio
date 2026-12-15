import { AnimatePresence, motion } from "motion/react";
import { lazy, Suspense, useCallback } from "react";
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
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.985 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
        >
          <Suspense fallback={<div className="fixed inset-0 bg-base" />}>
            {open.format === "epub" && <EpubReader open={open} onClose={onClose} />}
            {open.format === "pdf" && <PdfReader open={open} onClose={onClose} />}
            {["cbz", "cbr", "cb7", "imgdir"].includes(open.format) && <ComicReader open={open} onClose={onClose} />}
            {["mobi", "azw3", "azw", "fb2"].includes(open.format) && <HtmlReader open={open} onClose={onClose} />}
          </Suspense>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
