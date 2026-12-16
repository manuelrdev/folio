import { useEffect, useRef } from "react";
import { useAnimationsActive } from "../../hooks/useAnimationsActive";
import { ambientClock } from "../../lib/ambientClock";
import { fileSrc } from "../../lib/platform";
import { usePlayer } from "../../store/player";
import { useReader } from "../../store/reader";
import { useSettings, type PictureId } from "../../store/settings";
import { StarCanvas } from "./StarCanvas";
import galaxy from "../../assets/backdrops/galaxy.webp";
import nebula from "../../assets/backdrops/nebula.webp";
import aurora from "../../assets/backdrops/aurora.webp";
import library from "../../assets/backdrops/library.webp";
import dusk from "../../assets/backdrops/dusk.webp";

export const PICTURES: Record<Exclude<PictureId, "custom">, { src: string; label: string }> = {
  galaxy: { src: galaxy, label: "Event Horizon" },
  nebula: { src: nebula, label: "Violet Nebula" },
  aurora: { src: aurora, label: "Northern Lights" },
  library: { src: library, label: "Cozy Library" },
  dusk: { src: dusk, label: "Moonlit Dunes" },
};

interface Props {
  /** 0..1 — the dashboard shows the full scene; other pages dim it. */
  intensity: number;
}

const TAU = Math.PI * 2;
/** smooth 0 → 1 → 0 over `period` ms */
const wave = (t: number, period: number) => (1 - Math.cos((t / period) * TAU)) / 2;
const sin = (t: number, period: number) => Math.sin((t / period) * TAU);

/**
 * Moves an element with the shared ambient clock: `fn(elapsedMs)` returns its
 * transform. Runs in lockstep with the star canvas, so each tick composites once.
 */
function useAmbientTransform<T extends HTMLElement>(fn: (t: number) => string) {
  const ref = useRef<T>(null);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(
    () =>
      ambientClock.subscribe((t) => {
        if (ref.current) ref.current.style.transform = fnRef.current(t);
      }),
    [],
  );
  return ref;
}

/** Soft colour pool: fades out inside its own box, so it needs no (very costly) blur filter. */
const pool = (color: string) => `radial-gradient(closest-side, ${color}, color-mix(in srgb, ${color} 45%, transparent) 45%, transparent)`;

function Galaxy() {
  const spin = useAmbientTransform<HTMLImageElement>((t) => `rotate(${((t / 240_000) * 360) % 360}deg)`);
  return (
    <div className="absolute left-1/2 top-[38%] h-[190vmax] w-[190vmax] -translate-x-1/2 -translate-y-1/2">
      <img
        ref={spin}
        src={galaxy}
        alt=""
        className="absolute inset-[22%] h-[56%] w-[56%] object-cover opacity-90 will-change-transform"
        style={{ maskImage: "radial-gradient(circle, #000 35%, transparent 70%)", WebkitMaskImage: "radial-gradient(circle, #000 35%, transparent 70%)" }}
      />
    </div>
  );
}

function Aurora() {
  const a = useAmbientTransform<HTMLDivElement>(
    (t) => `translate3d(${7 * sin(t, 38_000)}vw, ${5 * sin(t, 27_000)}vh, 0) scale(${1.02 + 0.12 * sin(t, 33_000)})`,
  );
  const b = useAmbientTransform<HTMLDivElement>(
    (t) => `translate3d(${-10 * wave(t, 46_000)}vw, ${-6 * wave(t, 46_000)}vh, 0) scale(${1.1 - 0.15 * wave(t, 46_000)})`,
  );
  const c = useAmbientTransform<HTMLDivElement>(
    (t) => `translate3d(${-6 * sin(t + 12_000, 38_000)}vw, ${4 * sin(t + 12_000, 29_000)}vh, 0) scale(${1 + 0.1 * sin(t, 41_000)})`,
  );
  return (
    <>
      <div className="absolute inset-0 bg-[#070a10]" />
      <div ref={a} className="absolute -left-[20%] -top-[35%] h-[100vh] w-[80vw] opacity-60 will-change-transform" style={{ background: pool("var(--theme-glow-1)") }} />
      <div ref={b} className="absolute right-[-25%] top-[-25%] h-[110vh] w-[75vw] opacity-50 will-change-transform" style={{ background: pool("var(--theme-glow-2)") }} />
      <div ref={c} className="absolute bottom-[-45%] left-[15%] h-[100vh] w-[80vw] opacity-40 will-change-transform" style={{ background: pool("#7c3aed") }} />
    </>
  );
}

/**
 * Picture backdrops (presets and the user's own image): a slow Ken Burns pan / zoom,
 * plus two soft light pools drifting across it in the theme colours, so the scene
 * breathes instead of sitting still. Transforms only.
 */
function Picture({ src }: { src: string | undefined }) {
  const kenBurns = useAmbientTransform<HTMLImageElement>((t) => {
    const p = wave(t, 70_000);
    const q = sin(t, 97_000);
    return `scale(${1.08 + 0.08 * p}) translate3d(${-2.2 * p + 0.8 * q}%, ${-1.6 * p}%, 0)`;
  });
  const lightA = useAmbientTransform<HTMLDivElement>(
    (t) => `translate3d(${10 * sin(t, 52_000)}vw, ${6 * sin(t, 37_000)}vh, 0) scale(${1 + 0.1 * sin(t, 44_000)})`,
  );
  const lightB = useAmbientTransform<HTMLDivElement>(
    (t) => `translate3d(${-8 * sin(t + 20_000, 61_000)}vw, ${5 * sin(t + 9_000, 43_000)}vh, 0)`,
  );
  return (
    <>
      <img ref={kenBurns} src={src} alt="" className="absolute inset-0 h-full w-full object-cover will-change-transform" />
      <div ref={lightA} className="absolute -left-[15%] -top-[25%] h-[90vh] w-[70vw] opacity-45 mix-blend-soft-light will-change-transform"
        style={{ background: pool("var(--theme-glow-1)") }} />
      <div ref={lightB} className="absolute -bottom-[30%] -right-[10%] h-[80vh] w-[60vw] opacity-30 mix-blend-screen will-change-transform"
        style={{ background: pool("var(--theme-glow-2)") }} />
    </>
  );
}

/**
 * Layered ambient background:
 *   base → preset scene (image / colour pools) → star canvas → theme light spill → vignette
 * Everything moves on the shared ambient clock (capped fps, transforms only) and
 * freezes when the window is in the background, a reader or the full-screen
 * player is open, in Eco Mode, or with reduced motion.
 */
export function AmbientBackdrop({ intensity }: Props) {
  const preset = useSettings((s) => s.backdrop);
  const picture = useSettings((s) => s.picture);
  const custom = useSettings((s) => s.customBackdrop);
  const active = useAnimationsActive();
  useEffect(() => ambientClock.setRunning(active), [active]);
  // Behind an opaque reader or the full-screen player the scene isn't just paused but
  // unmounted: no canvas, images or compositing layers held in GPU memory. The clock
  // keeps its time, so the scene comes back exactly where it was.
  const readerOpen = useReader((s) => !!s.open);
  const playerFull = usePlayer((s) => s.expanded);
  const covered = readerOpen || playerFull;

  const pictureSrc =
    picture === "custom" && custom ? fileSrc(custom) : PICTURES[picture === "custom" ? "galaxy" : picture].src;

  return (
    <div
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-canvas"
      aria-hidden
    >
      {!covered && (<>
      <div className="absolute inset-0 transition-opacity duration-700" style={{ opacity: 0.25 + intensity * 0.75 }}>
        {preset === "galaxy" && (
          <>
            <Galaxy />
            {/* theme re-tint of the galaxy arms */}
            <div
              className="absolute inset-0 mix-blend-color opacity-60"
              style={{ background: "radial-gradient(60% 55% at 60% 40%, var(--theme-glow-1), transparent 70%)" }}
            />
            <StarCanvas mode="twinkle" density={0.7} />
          </>
        )}

        {preset === "starfield" && (
          <>
            <div
              className="absolute inset-0"
              style={{ background: "radial-gradient(120% 80% at 50% 0%, color-mix(in srgb, var(--theme-surface-tint) 80%, #0b1322), #070a0f 70%)" }}
            />
            <StarCanvas mode="constellation" />
          </>
        )}

        {preset === "aurora" && (
          <>
            <Aurora />
            <StarCanvas mode="twinkle" density={0.35} />
          </>
        )}

        {preset === "picture" && (
          <>
            <Picture src={pictureSrc} />
          </>
        )}
      </div>

      {/* ambient light spill from the top that tints the first row of cards */}
      <div
        className="absolute inset-x-0 top-0 h-[60vh] opacity-40"
        style={{
          background:
            "radial-gradient(50% 70% at 30% 0%, color-mix(in srgb, var(--theme-glow-1) 55%, transparent), transparent 70%), radial-gradient(40% 60% at 80% 0%, color-mix(in srgb, var(--theme-glow-2) 40%, transparent), transparent 70%)",
        }}
      />
      {/* vignette + bottom fade for legibility */}
      <div className="absolute inset-0" style={{ background: "radial-gradient(120% 90% at 50% 30%, transparent 40%, rgba(5,8,12,0.75) 100%)" }} />
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: 1 - intensity * 0.55,
          background: "linear-gradient(180deg, rgba(9,13,18,0.25) 0%, rgba(9,13,18,0.85) 55%, #090d12 100%)",
        }}
      />
      </>)}
    </div>
  );
}
