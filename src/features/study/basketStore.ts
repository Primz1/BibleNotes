import { create } from 'zustand';

export type BasketRef = {
  bookId: number;
  chapter: number;
  verse: number;
};

export type BasketItem = {
  id: string;
  ref: BasketRef;
  source?: {
    strongsNumber?: string;
    lemma?: string | null;
    transliteration?: string | null;
    count?: number;
    englishQuery?: string;
  };
};

type BasketState = {
  items: BasketItem[];
  addItem: (item: Omit<BasketItem, 'id'> & { id?: string }) => void;
  removeItem: (id: string) => void;
  toggleRef: (ref: BasketRef, source?: BasketItem['source']) => void;
  hasRef: (ref: BasketRef) => boolean;
  moveItem: (from: number, to: number) => void;
  clear: () => void;
};

function refKey(ref: BasketRef): string {
  return `${ref.bookId}:${ref.chapter}:${ref.verse}`;
}

function makeId(ref: BasketRef): string {
  return `bask_${refKey(ref)}`;
}

export const useBasketStore = create<BasketState>((set, get) => ({
  items: [],

  addItem: (item) => {
    const id = item.id ?? makeId(item.ref);
    const key = refKey(item.ref);
    set((state) => {
      if (state.items.some((i) => refKey(i.ref) === key)) return state;
      return { items: [...state.items, { ...item, id }] };
    });
  },

  removeItem: (id) => {
    set((state) => ({ items: state.items.filter((i) => i.id !== id) }));
  },

  toggleRef: (ref, source) => {
    const key = refKey(ref);
    const existing = get().items.find((i) => refKey(i.ref) === key);
    if (existing) {
      set((state) => ({ items: state.items.filter((i) => i.id !== existing.id) }));
      return;
    }
    get().addItem({ ref, source });
  },

  hasRef: (ref) => get().items.some((i) => refKey(i.ref) === refKey(ref)),

  moveItem: (from, to) => {
    set((state) => {
      if (from < 0 || to < 0 || from >= state.items.length || to >= state.items.length) {
        return state;
      }
      const next = [...state.items];
      const [row] = next.splice(from, 1);
      if (!row) return state;
      next.splice(to, 0, row);
      return { items: next };
    });
  },

  clear: () => set({ items: [] }),
}));
