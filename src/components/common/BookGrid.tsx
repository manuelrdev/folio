import { useVirtualizer } from "@tanstack/react-virtual";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { Book } from "../../lib/types";
import { BookCard } from "./BookCard";
import { useScrollElement } from "./ScrollContext";

/** Virtualised responsive cover grid bound to the main scroll container. */
export function BookGrid({ books, minCard = 150 }: { books: Book[]; minCard?: number }) {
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
            <BookCard key={b.id} book={b} width={cardW} />
          ))}
        </div>
      ))}
    </div>
  );
}
