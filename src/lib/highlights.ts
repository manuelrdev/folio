import type { Highlight } from "./types";

/** The six study colours. `fill` is used translucently so text stays legible
 *  on paper, sepia, dark and inverted pages alike. */
export const HL_COLORS: Record<string, string> = {
  yellow: "#facc15",
  green: "#4ade80",
  blue: "#60a5fa",
  pink: "#f472b6",
  purple: "#a78bfa",
  orange: "#fb923c",
};
export const HL_ORDER = ["yellow", "green", "blue", "pink", "purple", "orange"] as const;
export const HL_LABEL: Record<string, string> = {
  yellow: "Yellow", green: "Green", blue: "Blue", pink: "Pink", purple: "Purple", orange: "Orange",
};

/** Older builds used "teal": map anything unknown to a current colour. */
export function hlColor(c: string): string {
  if (HL_COLORS[c]) return HL_COLORS[c];
  if (c === "teal") return HL_COLORS.green;
  return HL_COLORS.yellow;
}

export const HL_OPACITY = 0.38;

// ---------------------------------------------------------------- PDF anchors

/** A PDF highlight: page number + rectangles normalised to the page box (0..1). */
export interface PdfAnchor {
  p: number;
  r: [number, number, number, number][];
}

export function encodePdfAnchor(a: PdfAnchor): string {
  return `pdf:${JSON.stringify(a)}`;
}

export function decodePdfAnchor(loc: string): PdfAnchor | null {
  if (!loc.startsWith("pdf:")) return null;
  try {
    const a = JSON.parse(loc.slice(4)) as PdfAnchor;
    return typeof a.p === "number" && Array.isArray(a.r) ? a : null;
  } catch {
    return null;
  }
}

/** Human label for where a highlight sits. */
export function hlPlace(h: Highlight): string {
  const a = decodePdfAnchor(h.location);
  if (a) return `Page ${a.p}`;
  return h.chapter?.trim() || "Chapter";
}

/** Group highlights (already in reading order) by page / chapter. */
export function groupHighlights(hs: Highlight[]): { label: string; items: Highlight[] }[] {
  const out: { label: string; items: Highlight[] }[] = [];
  const sorted = [...hs].sort((a, b) => a.position - b.position || a.created - b.created);
  for (const h of sorted) {
    const label = hlPlace(h);
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(h);
    else out.push({ label, items: [h] });
  }
  return out;
}

/** Merge adjacent rects on the same text line so highlights render as clean bars. */
export function mergeLineRects(rects: [number, number, number, number][]): [number, number, number, number][] {
  const sorted = rects
    .filter(([, , w, h]) => w > 0.001 && h > 0.001)
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  const out: [number, number, number, number][] = [];
  for (const r of sorted) {
    const last = out[out.length - 1];
    if (last) {
      const sameLine = Math.abs(last[1] - r[1]) < Math.min(last[3], r[3]) * 0.5;
      const touching = r[0] <= last[0] + last[2] + 0.015;
      if (sameLine && touching) {
        const x1 = Math.min(last[0], r[0]);
        const x2 = Math.max(last[0] + last[2], r[0] + r[2]);
        const y1 = Math.min(last[1], r[1]);
        const y2 = Math.max(last[1] + last[3], r[1] + r[3]);
        out[out.length - 1] = [x1, y1, x2 - x1, y2 - y1];
        continue;
      }
    }
    out.push([...r]);
  }
  return out;
}
