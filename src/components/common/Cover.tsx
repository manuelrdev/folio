import { useState } from "react";
import { placeholderColors } from "../../lib/color";
import { fileSrc } from "../../lib/platform";
import type { Book } from "../../lib/types";

interface Props {
  book: Pick<Book, "title" | "authors" | "cover320" | "cover640" | "palette">;
  size?: "sm" | "lg";
  className?: string;
  rounded?: string;
}

export function Cover({ book, size = "sm", className = "", rounded = "rounded-lg" }: Props) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState<string | null>(null);
  const src = size === "lg" ? book.cover640 ?? book.cover320 : book.cover320;
  if (src && !failed) {
    return (
      <img
        key={src}
        src={fileSrc(src)}
        onLoad={() => setLoaded(src)}
        alt={book.title}
        loading="lazy"
        decoding="async"
        draggable={false}
        onError={() => setFailed(true)}
        className={`aspect-[2/3] w-full object-cover transition-opacity duration-500 ${loaded === src ? "opacity-100" : "opacity-0"} ${rounded} ${className}`}
        style={{ backgroundColor: book.palette?.darkMuted ?? "#111720" }}
      />
    );
  }
  const [a, b] = placeholderColors(book.title);
  return (
    <div
      className={`relative flex aspect-[2/3] w-full flex-col justify-between overflow-hidden p-[9%] ${rounded} ${className}`}
      style={{ background: book.palette ? `linear-gradient(155deg, ${book.palette.vibrant}, ${book.palette.darkMuted})` : `linear-gradient(155deg, ${a}, ${b})` }}
    >
      <div className="absolute inset-y-0 left-[6%] w-px bg-white/15" />
      <div className={`font-serif font-semibold leading-tight text-white/95 ${size === "lg" ? "text-2xl" : "text-[13px]"}`}
        style={{ textShadow: "0 1px 8px rgba(0,0,0,0.35)" }}>
        {book.title}
      </div>
      <div className={`truncate text-white/70 ${size === "lg" ? "text-sm" : "text-[10px]"}`}>{book.authors[0] ?? ""}</div>
    </div>
  );
}
