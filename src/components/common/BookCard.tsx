import { BookOpen, Headphones } from "lucide-react";
import { memo, useRef } from "react";
import { fmtLabel } from "../../lib/format";
import { openBook, primaryAction } from "../../lib/open";
import type { Book } from "../../lib/types";
import { useRouter } from "../../store/router";
import { useSettings } from "../../store/settings";
import { useTheme } from "../../store/theme";
import { useT } from "../../lib/i18n";
import { Cover } from "./Cover";

interface Props {
  book: Book;
  width?: number;
  showMeta?: boolean;
}

export const BookCard = memo(function BookCard({ book, width, showMeta = true }: Props) {
  const go = useRouter((s) => s.go);
  const hoverTint = useSettings((s) => s.hoverTint);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const t = useT();
  const action = primaryAction(book);

  const enter = () => {
    if (!hoverTint || !book.palette) return;
    timer.current = setTimeout(() => useTheme.getState().setBookPalette(book.palette, "hover"), 250);
  };
  const leave = () => {
    if (timer.current) clearTimeout(timer.current);
    useTheme.getState().clear("hover");
  };

  return (
    <div style={{ width }} className="group shrink-0" onMouseEnter={enter} onMouseLeave={leave}>
      <div
        role="button"
        tabIndex={0}
        onClick={() => go({ name: "book", id: book.id })}
        onKeyDown={(e) => e.key === "Enter" && go({ name: "book", id: book.id })}
        className="cover-card relative cursor-pointer overflow-hidden rounded-xl shadow-[0_12px_30px_-14px_rgba(0,0,0,0.8)] outline-none ring-accent/60 focus-visible:ring-2"
        style={{ viewTransitionName: `cover-${book.id}` } as React.CSSProperties}
      >
        <Cover book={book} rounded="rounded-xl" />
        {book.progress > 0 && book.progress < 1 && (
          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/40">
            <div className="progress-fill h-full" style={{ width: `${book.progress * 100}%` }} />
          </div>
        )}
        {book.status === "completed" && (
          <div className="absolute right-2 top-2 rounded-full bg-black/55 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent backdrop-blur">
            Read
          </div>
        )}
        <div className="cover-footer absolute inset-x-0 bottom-0 border-t border-white/10 bg-black/45 p-2.5 backdrop-blur-md">
          <div className="mb-1 flex items-center gap-1">
            {book.formats.slice(0, 2).map((f) => (
              <span key={f} className="rounded bg-white/15 px-1 py-px text-[9px] font-bold uppercase tracking-wider text-white/85">
                {fmtLabel(f)}
              </span>
            ))}
          </div>
          <div className="line-clamp-2 text-[12px] font-semibold leading-tight text-white">{book.title}</div>
          {book.progress > 0 && (
            <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/15">
              <div className="progress-fill h-full" style={{ width: `${book.progress * 100}%` }} />
            </div>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              openBook(book, { prefer: action === "listen" ? "audio" : "read" });
            }}
            className="btn-accent mt-2 flex w-full items-center justify-center gap-1.5 rounded-lg py-1.5 text-[11px] font-semibold"
          >
            {action === "listen" ? <Headphones size={13} /> : <BookOpen size={13} />}
            {action === "listen" ? t("listen") : t("read")}
          </button>
        </div>
      </div>
      {showMeta && (
        <div className="mt-2 px-0.5">
          <div className="truncate text-[13px] font-medium text-ink">{book.title}</div>
          <div className="truncate text-[12px] text-ink-faint">{book.authors.join(", ") || "Unknown author"}</div>
        </div>
      )}
    </div>
  );
});
