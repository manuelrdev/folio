import {
  BookOpen, Crown, Flame, Clock, Hourglass, Headphones, Layers, Compass, Highlighter, Moon,
  Library, Sparkles, Star, Bookmark, Heart, Zap, Rocket, Feather, Filter,
  type LucideIcon,
} from "lucide-react";

const ICONS: Record<string, LucideIcon> = {
  "book-open": BookOpen, crown: Crown, flame: Flame, clock: Clock, hourglass: Hourglass,
  headphones: Headphones, layers: Layers, compass: Compass, highlighter: Highlighter, moon: Moon,
  library: Library, sparkles: Sparkles, star: Star, bookmark: Bookmark, heart: Heart, zap: Zap,
  rocket: Rocket, feather: Feather, filter: Filter,
};
export const ICON_NAMES = Object.keys(ICONS);

export function Icon({ name, size = 16, className }: { name: string | null | undefined; size?: number; className?: string }) {
  const C = ICONS[name ?? ""] ?? Filter;
  return <C size={size} className={className} />;
}
