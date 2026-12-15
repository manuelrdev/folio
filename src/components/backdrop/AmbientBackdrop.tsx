import { useAnimationsActive } from "../../hooks/useAnimationsActive";
import { fileSrc } from "../../lib/platform";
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

/**
 * Layered ambient background:
 *   base → preset scene (image / CSS mesh) → capped-FPS canvas → theme light spill → vignette
 * Only `transform` / `opacity` animate; everything pauses when the window is inactive.
 */
export function AmbientBackdrop({ intensity }: Props) {
  const preset = useSettings((s) => s.backdrop);
  const picture = useSettings((s) => s.picture);
  const custom = useSettings((s) => s.customBackdrop);
  const active = useAnimationsActive();

  const pictureSrc =
    picture === "custom" && custom ? fileSrc(custom) : PICTURES[picture === "custom" ? "galaxy" : picture].src;

  return (
    <div
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-base"
      data-anim={active ? "running" : "paused"}
      aria-hidden
    >
      <div className="absolute inset-0 transition-opacity duration-700" style={{ opacity: 0.25 + intensity * 0.75 }}>
        {preset === "galaxy" && (
          <>
            <div className="absolute left-1/2 top-[38%] h-[190vmax] w-[190vmax] -translate-x-1/2 -translate-y-1/2">
              <img
                src={galaxy}
                alt=""
                className="anim-spin-slow absolute inset-[22%] h-[56%] w-[56%] object-cover opacity-90"
                style={{ maskImage: "radial-gradient(circle, #000 35%, transparent 70%)", WebkitMaskImage: "radial-gradient(circle, #000 35%, transparent 70%)" }}
              />
            </div>
            {/* theme re-tint of the galaxy arms */}
            <div
              className="absolute inset-0 mix-blend-color opacity-60"
              style={{ background: "radial-gradient(60% 55% at 60% 40%, var(--theme-glow-1), transparent 70%)" }}
            />
            <StarCanvas mode="twinkle" active={active} density={0.7} />
          </>
        )}

        {preset === "starfield" && (
          <>
            <div
              className="absolute inset-0"
              style={{ background: "radial-gradient(120% 80% at 50% 0%, color-mix(in srgb, var(--theme-surface-tint) 80%, #0b1322), #070a0f 70%)" }}
            />
            <StarCanvas mode="constellation" active={active} />
          </>
        )}

        {preset === "aurora" && (
          <>
            <div className="absolute inset-0 bg-[#070a10]" />
            <div className="absolute inset-0 blur-[80px] will-change-transform">
              <div className="anim-blob-a absolute -left-[10%] -top-[20%] h-[70vh] w-[60vw] rounded-full opacity-55"
                style={{ background: "radial-gradient(circle, var(--theme-glow-1), transparent 65%)" }} />
              <div className="anim-blob-b absolute right-[-15%] top-[-10%] h-[80vh] w-[55vw] rounded-full opacity-45"
                style={{ background: "radial-gradient(circle, var(--theme-glow-2), transparent 65%)" }} />
              <div className="anim-blob-a absolute bottom-[-30%] left-[25%] h-[70vh] w-[60vw] rounded-full opacity-35 [animation-delay:-12s]"
                style={{ background: "radial-gradient(circle, #7c3aed, transparent 65%)" }} />
            </div>
            <StarCanvas mode="twinkle" active={active} density={0.35} />
          </>
        )}

        {preset === "picture" && (
          <>
            <img src={pictureSrc} alt="" className="anim-kenburns absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 mix-blend-soft-light opacity-50"
              style={{ background: "radial-gradient(70% 60% at 50% 20%, var(--theme-glow-1), transparent 70%)" }} />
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
    </div>
  );
}
