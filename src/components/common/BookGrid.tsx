import { useVirtualizer } from "@tanstack/react-virtual";
import { Check } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Book } from "../../lib/types";
import { BookCard } from "./BookCard";
import { useScrollElement } from "./ScrollContext";

/** Virtualised responsive cover grid bound to the main scroll container. */
export function BookGrid({ books, minCard = 150, selected, onToggle }: {
  books: Book[];
  minCard?: number;
  /** selection mode: clicking a card toggles it instead of opening it */
  selected?: Set<number>;
  onToggle?: (id: number) => void;
}) {
  const scrollEl = useScrollElement();
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  const [offset, setOffset] = useState(0);
  const gap = 22;

  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (ref.current && scrollEl) {
      const a = ref.current.getBoundingClientRect().top;
      const b = scrollEl.getBoundingClientRect().top;
      setOffset(a - b + scrollEl.scrollTop);
    }
  }, [scrollEl, width]);

  const cols = Math.max(2, Math.floor((width + gap) / (minCard + gap)));
  const cardW = (width - gap * (cols - 1)) / cols;
  const rowH = cardW * 1.5 + 52 + gap;
  const rows = Math.ceil(books.length / cols);

  const v = useVirtualizer({
    count: rows,
    getScrollElement: () => scrollEl,
    estimateSize: () => rowH,
    overscan: 3,
    scrollMargin: offset,
  });
  useEffect(() => v.measure(), [rowH, v]);

  return (
    <div ref={ref} className="relative w-full" style={{ height: v.getTotalSize() }}>
      {v.getVirtualItems().map((row) => (
        <div
          key={row.key}
          className="absolute left-0 flex w-full"
          style={{ top: row.start - offset, gap, height: rowH }}
        >
          {books.slice(row.index * cols, row.index * cols + cols).map((b) => (
            onToggle ? (
              <div key={b.id} className="relative shrink-0" style={{ width: cardW }}>
                <BookCard book={b} width={cardW} />
                <button type="button" aria-pressed={selected?.has(b.id)} aria-label={`Select ${b.title}`}
                  onClick={() => onToggle(b.id)}
                  className={`absolute inset-x-0 top-0 rounded-xl transition-colors ${selected?.has(b.id) ? "bg-[color-mix(in_srgb,var(--theme-accent)_22%,transparent)] ring-2 ring-accent" : "hover:bg-white/5"}`}
                  style={{ height: cardW * 1.5 }}>
                  <span className={`absolute right-2 top-2 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow ${selected?.has(b.id) ? "border-accent bg-accent text-black" : "border-white/70 bg-black/40"}`}>
                    {selected?.has(b.id) && <Check size={14} strokeWidth={3} />}
                  </span>
                </button>
              </div>
            ) : (
              <BookCard key={b.id} book={b} width={cardW} />
            )
          ))}
        </div>
      ))}
    </div>
  );
}
