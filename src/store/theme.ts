import { create } from "zustand";
import { ensureContrast, inkOn } from "../lib/color";
import type { Palette } from "../lib/types";
import { useSettings } from "./settings";

/** Palette sources in priority order: a hovered card wins over the player, which wins over a detail page. */
const PRIORITY = ["hover", "player", "detail"] as const;
type Source = (typeof PRIORITY)[number];

interface ThemeState {
  layers: Partial<Record<Source, Palette>>;
  /** The effective palette, or null for the user's global accent. */
  palette: Palette | null;
  setBookPalette: (p: Palette | null, source: Source) => void;
  clear: (source: Source) => void;
}

function resolve(layers: Partial<Record<Source, Palette>>): Palette | null {
  for (const s of PRIORITY) if (layers[s]) return layers[s]!;
  return null;
}

export const useTheme = create<ThemeState>((set, get) => ({
  layers: {},
  palette: null,
  setBookPalette: (p, source) => {
    const layers = { ...get().layers };
    if (p) layers[source] = p;
    else delete layers[source];
    set({ layers, palette: resolve(layers) });
  },
  clear: (source) => {
    if (!get().layers[source]) return;
    const layers = { ...get().layers };
    delete layers[source];
    set({ layers, palette: resolve(layers) });
  },
}));

/** Write theme CSS custom properties; registered @property values animate over 600ms. */
export function applyThemeVars(p: Palette | null) {
  const root = document.documentElement.style;
  const accentBase = useSettings.getState().accent;
  const accent = p ? p.accentSafe : ensureContrast(accentBase);
  root.setProperty("--theme-accent", accent);
  root.setProperty("--theme-accent-ink", inkOn(accent));
  root.setProperty("--theme-glow-1", p ? p.vibrant : accentBase);
  root.setProperty("--theme-glow-2", p ? p.lightVibrant : "#3b82f6");
  root.setProperty("--theme-surface-tint", p ? p.darkMuted : "#0f1a1f");
}
