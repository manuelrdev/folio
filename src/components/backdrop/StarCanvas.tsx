import { useEffect, useRef } from "react";
import { ambientClock } from "../../lib/ambientClock";

interface Props {
  mode: "twinkle" | "constellation";
  density?: number;
}

interface Star {
  /** position, normalised to 0..1 so a resize never reshuffles the sky */
  x: number;
  y: number;
  /** depth 0.2..1 (size, brightness, drift speed) */
  z: number;
  /** twinkle phase */
  tw: number;
  /** drift in px per ms (constellation mode) */
  vx: number;
  vy: number;
}

const SPRITE = 32;
const CORE = 5; // solid core radius inside the sprite; the rest is a soft halo
/** sprite size that gives a core of radius `r` px */
const spriteSize = (r: number) => (r * SPRITE) / CORE;
const LINK = 120; // max constellation link length, px
const LINK_BUCKETS = 4; // line alphas are quantised so all links draw in 4 strokes

function readGlow(fallback: string) {
  return getComputedStyle(document.documentElement).getPropertyValue("--theme-glow-1").trim() || fallback;
}

/** A soft round star, pre-rendered once and stamped with drawImage (much cheaper than arc + fill). */
function makeSprite(color: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = SPRITE;
  const g = c.getContext("2d")!;
  g.fillStyle = color;
  g.shadowColor = color;
  g.shadowBlur = 9;
  g.beginPath();
  g.arc(SPRITE / 2, SPRITE / 2, CORE, 0, Math.PI * 2);
  g.fill();
  return c;
}

function makeStar(): Star {
  return {
    x: Math.random(),
    y: Math.random(),
    z: 0.2 + Math.random() * 0.8,
    tw: Math.random() * Math.PI * 2,
    vx: (Math.random() - 0.5) * 0.0036,
    vy: (Math.random() - 0.5) * 0.0024,
  };
}

/**
 * Star layer driven by the shared ambient clock (capped fps, paused with the
 * rest of the backdrop). Stars are sprites; constellation links are batched
 * into a handful of strokes.
 */
export function StarCanvas({ mode, density = 1 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d", { alpha: true })!;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const white = makeSprite("#ffffff");
    let glow = readGlow("#10d9a8");
    let glowSprite = makeSprite(glow);
    let w = 0;
    let h = 0;
    let stars: Star[] = [];
    let now = 0;
    let ticks = 0;
    const px = new Float32Array(2048); // scratch: projected x/y of foreground stars
    const links: Path2D[] = [];

    const draw = (t: number) => {
      now = t;
      if (!w || !h) return;
      if (ticks++ % 12 === 0) {
        const g = readGlow(glow);
        if (g !== glow) {
          glow = g;
          glowSprite = makeSprite(glow);
        }
      }
      ctx.clearRect(0, 0, w, h);
      const drift = t * 0.0032;
      const constellation = mode === "constellation";
      const spanX = w + 20;
      const spanY = h + 20;
      let fg = 0;

      if (constellation) {
        for (let b = 0; b < LINK_BUCKETS; b++) links[b] = new Path2D();
      }
      for (const s of stars) {
        let x = s.x * w;
        let y = s.y * h;
        if (constellation) {
          x = ((((x + s.vx * s.z * t) % spanX) + spanX) % spanX) - 10;
          y = ((((y + s.vy * s.z * t) % spanY) + spanY) % spanY) - 10;
          if (s.z > 0.6 && fg < px.length / 2) {
            // link to every earlier foreground star within reach
            for (let j = 0; j < fg; j++) {
              const dx = x - px[j * 2];
              const dy = y - px[j * 2 + 1];
              const d2 = dx * dx + dy * dy;
              if (d2 < LINK * LINK) {
                const b = Math.min(LINK_BUCKETS - 1, Math.floor((1 - Math.sqrt(d2) / LINK) * LINK_BUCKETS));
                links[b].moveTo(x, y);
                links[b].lineTo(px[j * 2], px[j * 2 + 1]);
              }
            }
            px[fg * 2] = x;
            px[fg * 2 + 1] = y;
            fg++;
          }
        }
        const tw = 0.55 + 0.45 * Math.sin(s.tw + drift * (1 + s.z));
        const size = spriteSize(s.z * (constellation ? 1.5 : 1.2));
        ctx.globalAlpha = tw * (0.35 + s.z * 0.65);
        ctx.drawImage(s.z > 0.85 ? glowSprite : white, x - size / 2, y - size / 2, size, size);
      }
      if (constellation) {
        ctx.lineWidth = 0.6;
        ctx.strokeStyle = glow;
        for (let b = 0; b < LINK_BUCKETS; b++) {
          ctx.globalAlpha = ((b + 0.5) / LINK_BUCKETS) * 0.16;
          ctx.stroke(links[b]);
        }
      }
      ctx.globalAlpha = 1;
    };

    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(((w * h) / (mode === "constellation" ? 9000 : 6000)) * density);
      // grow / shrink the sky without moving the stars already in it
      if (stars.length > count) stars.length = count;
      while (stars.length < count) stars.push(makeStar());
      draw(now);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    const unsubscribe = ambientClock.subscribe(draw);
    return () => {
      ro.disconnect();
      unsubscribe();
    };
  }, [mode, density]);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}
