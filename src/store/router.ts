import { create } from "zustand";

export type Route =
  | { name: "dashboard" }
  | { name: "library"; kind: "audio" | "book" | "comic" | "multi" | "all" }
  | { name: "explore"; kind: "authors" | "genres" | "series" | "publishers" }
  | { name: "filter"; kind: "author" | "genre" | "series" | "publisher"; value: string }
  | { name: "scope"; id: number }
  | { name: "collection"; id: number }
  | { name: "book"; id: number; tab?: "details" | "files" | "log" | "highlights" }
  | { name: "stats" }
  | { name: "history" }
  | { name: "achievements" }
  | { name: "settings"; section?: string };

interface RouterState {
  route: Route;
  stack: Route[];
  go: (r: Route) => void;
  back: () => void;
  replace: (r: Route) => void;
}

export const useRouter = create<RouterState>((set, get) => ({
  route: { name: "dashboard" },
  stack: [],
  go: (r) => {
    const cur = get().route;
    if (JSON.stringify(cur) === JSON.stringify(r)) return;
    set({ route: r, stack: [...get().stack.slice(-30), cur] });
  },
  back: () => {
    const stack = [...get().stack];
    const prev = stack.pop();
    set({ route: prev ?? { name: "dashboard" }, stack });
  },
  replace: (r) => set({ route: r }),
}));

export function routeKey(r: Route): string {
  return JSON.stringify(r);
}
