import type { Book, ScopeRule, ScopeRules } from "./types";

export const RULE_FIELDS: { value: ScopeRule["field"]; label: string; ops: ScopeRule["op"][] }[] = [
  { value: "status", label: "Status", ops: ["is", "isnot"] },
  { value: "genre", label: "Genre", ops: ["contains", "isnot"] },
  { value: "author", label: "Author", ops: ["contains", "isnot"] },
  { value: "format", label: "Format", ops: ["is", "isnot"] },
  { value: "rating", label: "Rating", ops: ["gte", "lte", "is"] },
  { value: "progress", label: "Progress %", ops: ["gte", "lte"] },
  { value: "title", label: "Title", ops: ["contains"] },
  { value: "series", label: "Series", ops: ["contains", "is"] },
  { value: "publisher", label: "Publisher", ops: ["contains", "is", "isnot"] },
  { value: "language", label: "Language", ops: ["is", "isnot"] },
  { value: "added", label: "Added within (days)", ops: ["within"] },
];

export const OP_LABEL: Record<ScopeRule["op"], string> = {
  is: "is", isnot: "is not", contains: "contains", gte: "≥", lte: "≤", within: "last",
};

function test(book: Book, r: ScopeRule): boolean {
  const v = r.value.trim().toLowerCase();
  const num = parseFloat(r.value);
  const strMatch = (s: string | null | undefined) => {
    const x = (s ?? "").toLowerCase();
    if (r.op === "contains") return x.includes(v);
    if (r.op === "is") return x === v;
    if (r.op === "isnot") return !x.includes(v);
    return false;
  };
  const listMatch = (arr: string[]) => {
    const has = arr.some((x) => x.toLowerCase().includes(v));
    return r.op === "isnot" ? !has : has;
  };
  switch (r.field) {
    case "status": return r.op === "isnot" ? book.status !== v : book.status === v;
    case "genre": return listMatch(book.genres);
    case "author": return listMatch(book.authors);
    case "format": {
      const has = book.categories.includes(v as never) || book.formats.includes(v);
      return r.op === "isnot" ? !has : has;
    }
    case "rating":
      return r.op === "gte" ? book.rating >= num : r.op === "lte" ? book.rating <= num : book.rating === num;
    case "progress": {
      const p = book.progress * 100;
      return r.op === "gte" ? p >= num : p <= num;
    }
    case "title": return strMatch(book.title);
    case "series": return strMatch(book.series);
    case "publisher": return strMatch(book.publisher);
    case "language": return strMatch(book.language);
    case "added": return Date.now() - book.dateAdded <= num * 86400000;
  }
  return false;
}

export function matchScope(book: Book, rules: ScopeRules | null | undefined): boolean {
  if (!rules || !rules.rules?.length) return true;
  return rules.match === "any" ? rules.rules.some((r) => test(book, r)) : rules.rules.every((r) => test(book, r));
}
