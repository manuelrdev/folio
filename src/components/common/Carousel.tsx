import { useVirtualizer } from "@tanstack/react-virtual";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useRef, type ReactNode } from "react";
import type { Book } from "../../lib/types";
import { BookCard } from "./BookCard";
import { SectionTitle } from "./ui";

interface Props {
  title: ReactNode;
  books: Book[];
  cardWidth?: number;
  action?: ReactNode;
}

/** Horizontally virtualised cover carousel. */
export function Carousel({ title, books, cardWidth = 150, action }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const gap = 18;
  const v = useVirtualizer({
    horizontal: true,
    count: books.length,
    getScrollElement: () => ref.current,
    estimateSize: () => cardWidth + gap,
    overscan: 4,
  });
  const scroll = (dir: number) => ref.current?.scrollBy({ left: dir * (ref.current.clientWidth * 0.8), behavior: "smooth" });
  if (!books.length) return null;
  return (
    <section className="mb-9">
      <SectionTitle
        action={
          <div className="flex items-center gap-2">
            {action}
            <button onClick={() => scroll(-1)} className="btn-ghost rounded-lg p-1.5" aria-label="Scroll left"><ChevronLeft size={16} /></button>
            <button onClick={() => scroll(1)} className="btn-ghost rounded-lg p-1.5" aria-label="Scroll right"><ChevronRight size={16} /></button>
          </div>
        }
      >
        {title}
      </SectionTitle>
      <div ref={ref} className="no-scrollbar -mx-2 overflow-x-auto px-2 pb-2 pt-2">
        <div className="relative" style={{ width: v.getTotalSize(), height: cardWidth * 1.5 + 46 }}>
          {v.getVirtualItems().map((item) => (
            <div key={books[item.index].id} className="absolute top-0" style={{ left: item.start, width: cardWidth }}>
              <BookCard book={books[item.index]} width={cardWidth} />
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
