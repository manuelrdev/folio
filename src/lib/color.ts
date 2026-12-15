import type { Palette } from "./types";

export function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  return [parseInt(n.slice(0, 2), 16), parseInt(n.slice(2, 4), 16), parseInt(n.slice(4, 6), 16)];
}

export function rgbToHex([r, g, b]: [number, number, number]): string {
  return "#" + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
}

function lum([r, g, b]: [number, number, number]) {
  const c = (v: number) => {
    v /= 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
}

export function contrast(a: string, b: string): number {
  const la = lum(hexToRgb(a));
  const lb = lum(hexToRgb(b));
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

/** Lighten until WCAG AA (4.5:1) against the dark surface. */
export function ensureContrast(hex: string, against = "#111720", ratio = 4.5): string {
  let [r, g, b] = hexToRgb(hex);
  let out = hex;
  for (let i = 0; i < 40 && contrast(out, against) < ratio; i++) {
    r += (255 - r) * 0.08;
    g += (255 - g) * 0.08;
    b += (255 - b) * 0.08;
    out = rgbToHex([r, g, b]);
  }
  return out;
}

/** Best readable ink (dark or light) on top of an accent colour. */
export function inkOn(hex: string): string {
  return contrast(hex, "#04130f") >= contrast(hex, "#ffffff") ? "#04130f" : "#ffffff";
}

export function withAlpha(hex: string, a: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

export const DEFAULT_ACCENTS = ["#10d9a8", "#60a5fa", "#a78bfa", "#f472b6", "#fbbf24", "#fb7185", "#34d399", "#22d3ee"];

export function paletteFromAccent(accent: string): Palette {
  return {
    dominant: accent,
    vibrant: accent,
    lightVibrant: accent,
    darkMuted: "#0f1a1f",
    accentSafe: ensureContrast(accent),
  };
}

/** Deterministic gradient for books without cover art. */
export function placeholderColors(seed: string): [string, string] {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const hue = h % 360;
  return [`hsl(${hue} 45% 28%)`, `hsl(${(hue + 40) % 360} 55% 14%)`];
}
