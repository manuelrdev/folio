import { create } from "zustand";
import { api } from "../lib/api";
import type { Lang } from "../lib/i18n";

export type BackdropPreset = "galaxy" | "starfield" | "aurora" | "picture";
export type PictureId = "galaxy" | "nebula" | "aurora" | "library" | "dusk" | "custom";
export type ReaderTheme = "paper" | "sepia" | "slate" | "oled";
export type ReaderLayout = "spread" | "single" | "scroll";
export type PdfMode = "single" | "spread" | "scroll";
export type PdfFit = "width" | "page" | number;
export interface PdfView {
  mode: PdfMode;
  fit: PdfFit;
  coverAlone: boolean;
}
export type ComicMode = "rtl" | "ltr" | "webtoon" | "double";
export type ComicFit = "width" | "height" | "original";

export const WIDGETS = ["streak", "current", "goal", "dna", "challenge", "highlight", "gems", "rhythm"] as const;
export type WidgetId = (typeof WIDGETS)[number];

export interface ReaderPrefs {
  font: string;
  fontSize: number;
  lineHeight: number;
  margin: number;
  align: "left" | "justify";
  theme: ReaderTheme;
  layout: ReaderLayout;
}

export interface SettingsState {
  loaded: boolean;
  userName: string;
  language: Lang;
  backdrop: BackdropPreset;
  picture: PictureId;
  customBackdrop: string | null;
  accent: string;
  ecoMode: boolean;
  hoverTint: boolean;
  autoUpdate: boolean;
  yearlyGoal: number;
  monthlyGoal: number;
  widgets: WidgetId[];
  hiddenWidgets: WidgetId[];
  sidebarCollapsed: boolean;
  reader: ReaderPrefs;
  comicMode: ComicMode | null;
  comicFit: ComicFit;
  comicCoverOffset: boolean;
  pdfInvert: boolean;
  pdfView: PdfView;
  /** warm, low-blue tint over every reader */
  eyeComfort: boolean;
  /** 0 = subtle warm cream … 1 = deep amber */
  eyeComfortWarmth: number;
  autoFetchMetadata: boolean;
  playbackRate: number;
  set: <K extends keyof Omit<SettingsState, "set" | "load" | "loaded">>(key: K, value: SettingsState[K]) => void;
  load: () => Promise<void>;
}

const defaults = {
  userName: "Reader",
  language: "en" as Lang,
  backdrop: "galaxy" as BackdropPreset,
  picture: "galaxy" as PictureId,
  customBackdrop: null,
  accent: "#10d9a8",
  ecoMode: false,
  hoverTint: true,
  autoUpdate: true,
  yearlyGoal: 24,
  monthlyGoal: 2,
  widgets: [...WIDGETS] as WidgetId[],
  hiddenWidgets: [] as WidgetId[],
  sidebarCollapsed: false,
  reader: {
    font: "serif",
    fontSize: 19,
    lineHeight: 1.6,
    margin: 48,
    align: "justify",
    theme: "slate",
    layout: "spread",
  } as ReaderPrefs,
  comicMode: null,
  comicFit: "height" as ComicFit,
  comicCoverOffset: true,
  pdfInvert: false,
  pdfView: { mode: "scroll", fit: "width", coverAlone: true } as PdfView,
  eyeComfort: false,
  eyeComfortWarmth: 0.45,
  autoFetchMetadata: true,
  playbackRate: 1,
};

export const useSettings = create<SettingsState>((set) => ({
  loaded: false,
  ...defaults,
  set: (key, value) => {
    set({ [key]: value } as Partial<SettingsState>);
    api.setSetting(key as string, value).catch(() => {});
  },
  load: async () => {
    try {
      const raw = await api.getSettings();
      const patch: Record<string, unknown> = {};
      for (const k of Object.keys(defaults)) {
        if (raw[k] !== undefined) patch[k] = raw[k];
      }
      if (patch.reader) patch.reader = { ...defaults.reader, ...(patch.reader as object) };
      if (patch.pdfView) patch.pdfView = { ...defaults.pdfView, ...(patch.pdfView as object) };
      // keep newly added widgets visible after upgrades
      if (Array.isArray(patch.widgets)) {
        const w = patch.widgets as WidgetId[];
        patch.widgets = [...w.filter((x) => WIDGETS.includes(x)), ...WIDGETS.filter((x) => !w.includes(x))];
      }
      set({ ...(patch as Partial<SettingsState>), loaded: true });
    } catch {
      set({ loaded: true });
    }
  },
}));
