import type { ReaderPrefs, ReaderTheme } from "../store/settings";

export const READER_THEMES: Record<ReaderTheme, { label: string; bg: string; fg: string; muted: string; chrome: string }> = {
  paper: { label: "Paper White", bg: "#faf8f3", fg: "#1f2328", muted: "#6b6f76", chrome: "rgba(250,248,243,0.86)" },
  sepia: { label: "Warm Sepia", bg: "#f3e9d2", fg: "#4b3a28", muted: "#8a7359", chrome: "rgba(243,233,210,0.86)" },
  slate: { label: "Slate Dark", bg: "#161b22", fg: "#d6dce4", muted: "#7d8794", chrome: "rgba(22,27,34,0.86)" },
  oled: { label: "Pure OLED Black", bg: "#000000", fg: "#c8c8c8", muted: "#6b6b6b", chrome: "rgba(0,0,0,0.86)" },
};

export const FONTS: Record<string, { label: string; css: string }> = {
  serif: { label: "Serif", css: `"Iowan Old Style", "Palatino Linotype", Palatino, Georgia, serif` },
  garamond: { label: "Garamond", css: `"EB Garamond", Garamond, "Apple Garamond", "Times New Roman", serif` },
  sans: { label: "Sans", css: `"Inter", "SF Pro Text", "Segoe UI", system-ui, sans-serif` },
  humanist: { label: "Humanist", css: `"Optima", "Candara", "Segoe UI", sans-serif` },
  mono: { label: "Mono", css: `"SF Mono", "Cascadia Code", Consolas, monospace` },
  original: { label: "Publisher", css: "inherit" },
};

export function isDarkTheme(t: ReaderTheme) {
  return t === "slate" || t === "oled";
}

export function readerCss(p: ReaderPrefs): Record<string, Record<string, string>> {
  const th = READER_THEMES[p.theme];
  const font = FONTS[p.font]?.css ?? FONTS.serif.css;
  return {
    "html, body": {
      background: `${th.bg} !important`,
      color: `${th.fg} !important`,
    },
    body: {
      "font-family": p.font === "original" ? "" : `${font} !important`,
      "line-height": `${p.lineHeight} !important`,
      "text-align": `${p.align} !important`,
      "-webkit-font-smoothing": "antialiased",
      "hyphens": "auto",
    },
    "p, li, div, span, blockquote": {
      "line-height": `${p.lineHeight} !important`,
      ...(p.font === "original" ? {} : { "font-family": `${font} !important` }),
    },
    // Publisher stylesheets (Calibre conversions especially) hard-code `color: #000` and
    // white backgrounds on their own classes; without this, a dark theme shows black text
    // on a dark page. SVG and images keep their own colours.
    "body *:not(svg):not(svg *):not(img)": {
      color: "inherit !important",
      "-webkit-text-fill-color": "currentColor !important",
      "background-color": "transparent !important",
      "border-color": `${th.muted} !important`,
    },
    "a, a:link, a:visited": { color: `${th.fg} !important`, "text-decoration-color": `${th.muted} !important` },
    "h1, h2, h3, h4, h5, h6": { color: `${th.fg} !important` },
    img: { "max-width": "100% !important", ...(isDarkTheme(p.theme) ? { filter: "brightness(0.9)" } : {}) },
    "::selection": { background: "rgba(16,217,168,0.3)" },
  };
}
