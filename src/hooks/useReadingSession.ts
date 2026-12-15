import { useEffect, useRef } from "react";
import { api } from "../lib/api";

/**
 * Tracks an active reading session. Time only accrues while the window is
 * visible and the reader interacted in the last 3 minutes.
 */
export function useReadingSession(bookId: number, fileId: number, getProgress: () => number) {
  const progressRef = useRef(getProgress);
  progressRef.current = getProgress;

  useEffect(() => {
    let id: number | null = null;
    let seconds = 0;
    let lastInput = Date.now();
    let alive = true;
    api.startSession(bookId, fileId, progressRef.current()).then((sid) => {
      if (alive) id = sid;
      else api.updateSession(sid, 0, progressRef.current());
    }).catch(() => {});

    const bump = () => (lastInput = Date.now());
    window.addEventListener("keydown", bump);
    window.addEventListener("pointermove", bump);
    window.addEventListener("wheel", bump);
    window.addEventListener("pointerdown", bump);

    const tick = setInterval(() => {
      if (document.visibilityState === "visible" && Date.now() - lastInput < 180000) seconds += 1;
    }, 1000);
    const flush = () => {
      if (id != null) api.updateSession(id, seconds, progressRef.current()).catch(() => {});
    };
    const save = setInterval(flush, 30000);
    return () => {
      alive = false;
      clearInterval(tick);
      clearInterval(save);
      flush();
      window.removeEventListener("keydown", bump);
      window.removeEventListener("pointermove", bump);
      window.removeEventListener("wheel", bump);
      window.removeEventListener("pointerdown", bump);
    };
  }, [bookId, fileId]);
}
