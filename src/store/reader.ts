import { create } from "zustand";

export interface OpenReader {
  bookId: number;
  fileId: number;
  format: string;
  path: string;
  location: string | null;
  progress: number;
  /** open at this highlight and pulse it */
  focusHighlight?: { id: number; location: string };
}

interface ReaderState {
  open: OpenReader | null;
  show: (r: OpenReader) => void;
  close: () => void;
}

export const useReader = create<ReaderState>((set) => ({
  open: null,
  show: (open) => set({ open }),
  close: () => set({ open: null }),
}));
