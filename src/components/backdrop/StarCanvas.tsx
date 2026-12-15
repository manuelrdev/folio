import { useEffect, useRef } from "react";

interface Props {
  mode: "twinkle" | "constellation";
  active: boolean;
  density?: number;
}

interface Star {
  x: number;
  y: number;
  z: number; // depth 0.2..1 (parallax + size)
  tw: number; // twinkle phase
  vx: number;
  vy: number;
}

function readVar(name: string, fallback: string) {
  const v = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return v || fallback;
}

/**
 * A single lightweight canvas layer capped at 30 fps. It stops its RAF loop
 * entirely when `active` is false so idle CPU stays near zero.
 */
export function StarCanvas({ mode, active, density = 1 }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const activeRef = useRef(active);
  activeRef.current = active;
  const startRef = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current!;
    const ctx = canvas.getContext("2d", { alpha: true })!;
    let w = 0;
    let h = 0;
    let stars: Star[] = [];
    let raf = 0;
    let last = 0;
    let glow = "#10d9a8";
    let frame = 0;
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const count = Math.round(((w * h) / (mode === "constellation" ? 9000 : 6000)) * density);
      stars = Array.from({ length: count }, () => ({
        x: Math.random() * w,
        y: Math.random() * h,
        z: 0.2 + Math.random() * 0.8,
        tw: Math.random() * Math.PI * 2,
        vx: (Math.random() - 0.5) * 0.06,
        vy: (Math.random() - 0.5) * 0.04,
      }));
      draw(0);
    };

    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      if (frame++ % 15 === 0) glow = readVar("--theme-glow-1", glow);
      const drift = t * 0.004;
      if (mode === "constellation") {
        // faint connecting lines between nearby foreground stars
        ctx.lineWidth = 0.6;
        const fg = stars.filter((s) => s.z > 0.6);
        for (let i = 0; i < fg.length; i++) {
          const a = fg[i];
          for (let j = i + 1; j < fg.length; j++) {
            const b = fg[j];
            const dx = a.x - b.x;
            const dy = a.y - b.y;
            const d2 = dx * dx + dy * dy;
            if (d2 < 120 * 120) {
              ctx.globalAlpha = (1 - Math.sqrt(d2) / 120) * 0.16;
              ctx.strokeStyle = glow;
              ctx.beginPath();
              ctx.moveTo(a.x, a.y);
              ctx.lineTo(b.x, b.y);
              ctx.stroke();
            }
          }
        }
      }
      for (const s of stars) {
        if (mode === "constellation") {
          s.x += s.vx * s.z * 2;
          s.y += s.vy * s.z * 2;
          if (s.x < -10) s.x = w + 10;
          if (s.x > w + 10) s.x = -10;
          if (s.y < -10) s.y = h + 10;
          if (s.y > h + 10) s.y = -10;
        }
        const tw = 0.55 + 0.45 * Math.sin(s.tw + drift * (1 + s.z));
        ctx.globalAlpha = tw * (0.35 + s.z * 0.65);
        const r = s.z * (mode === "constellation" ? 1.5 : 1.2);
        ctx.fillStyle = s.z > 0.85 ? glow : "#ffffff";
        ctx.beginPath();
        ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const loop = (t: number) => {
      if (!activeRef.current) {
        raf = 0;
        return;
      }
      raf = requestAnimationFrame(loop);
      if (t - last < 1000 / 30) return; // 30 fps cap
      last = t;
      draw(t);
    };
    startRef.current = () => {
      if (!raf && activeRef.current) raf = requestAnimationFrame(loop);
    };

    const ro = new ResizeObserver(resize);
    ro.observe(canvas);
    resize();
    startRef.current();
    return () => {
      ro.disconnect();
      cancelAnimationFrame(raf);
    };
  }, [mode, density]);

  useEffect(() => {
    if (active) startRef.current();
  }, [active]);

  return <canvas ref={ref} className="absolute inset-0 h-full w-full" aria-hidden />;
}
