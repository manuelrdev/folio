/**
 * One shared, frame-capped clock for every ambient (background) animation.
 *
 * The star canvas and the slow backdrop motions (galaxy spin, aurora drift,
 * Ken Burns) all advance on the same tick, so the window is re-composited — and
 * every translucent panel above the backdrop re-blurred — at most FPS times a
 * second instead of at the display's refresh rate (60–144 Hz). The motions are
 * slow enough that 24 fps is indistinguishable from 120.
 *
 * Time only advances while running, so pausing (window in the background, a
 * reader open, Eco Mode) freezes the scene exactly where it was.
 */
type Tick = (elapsed: number) => void;

const FPS = 24;
const FRAME = 1000 / FPS;

const subs = new Set<Tick>();
let running = false;
let raf = 0;
let last = 0;
let prev = 0;
let elapsed = 0;

function loop(t: number) {
  raf = requestAnimationFrame(loop);
  if (t - last < FRAME - 1) return;
  last = t;
  // never jump ahead after a stall (e.g. the tab was throttled)
  elapsed += Math.min(t - prev, 100);
  prev = t;
  for (const s of subs) s(elapsed);
}

function sync() {
  const want = running && subs.size > 0;
  if (want && !raf) {
    raf = requestAnimationFrame((t) => {
      last = prev = t;
      loop(t);
    });
  } else if (!want && raf) {
    cancelAnimationFrame(raf);
    raf = 0;
  }
}

export const ambientClock = {
  /** Subscribe to ticks; returns the unsubscribe function. */
  subscribe(fn: Tick): () => void {
    subs.add(fn);
    fn(elapsed); // paint the current state right away, even while paused
    sync();
    return () => {
      subs.delete(fn);
      sync();
    };
  },
  setRunning(on: boolean) {
    running = on;
    sync();
  },
};
