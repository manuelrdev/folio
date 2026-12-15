import { create } from "zustand";

export interface OpenReader {
  bookId: number;
  fileId: number;
  format: string;
  path: string;
  location: string | null;
  progress: number;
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
