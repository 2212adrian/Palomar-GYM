// src/stores/useModalDraftStore.ts
import { create } from 'zustand';

interface ModalDraftState {
  draftsByRoute: Record<string, Record<string, unknown>>;
  setDraft: <T>(routePath: string, key: string, value: T) => void;
  getDraft: <T>(routePath: string, key: string) => T | undefined;
  clearDraft: (routePath: string, key: string) => void;
  clearRouteDraftsExcept: (activeRoutePath: string) => void;
  clearAllDrafts: () => void;
}

const normalizeRoutePath = (routePath: string): string => {
  const clean = (routePath || '/').split('?')[0].trim();
  return clean || '/';
};

export const useModalDraftStore = create<ModalDraftState>((set, get) => ({
  draftsByRoute: {},

  setDraft: (routePath, key, value) => {
    const normalized = normalizeRoutePath(routePath);
    set((state) => ({
      draftsByRoute: {
        ...state.draftsByRoute,
        [normalized]: {
          ...(state.draftsByRoute[normalized] || {}),
          [key]: value,
        },
      },
    }));
  },

  getDraft: <T,>(routePath: string, key: string): T | undefined => {
    const normalized = normalizeRoutePath(routePath);
    const routeBucket = get().draftsByRoute[normalized];
    if (!routeBucket || !(key in routeBucket)) return undefined;
    return routeBucket[key] as T;
  },

  clearDraft: (routePath, key) => {
    const normalized = normalizeRoutePath(routePath);
    set((state) => {
      const existing = state.draftsByRoute[normalized];
      if (!existing || !(key in existing)) return state;
      const nextBucket = { ...existing };
      delete nextBucket[key];
      const nextRoutes = { ...state.draftsByRoute };
      if (Object.keys(nextBucket).length === 0) {
        delete nextRoutes[normalized];
      } else {
        nextRoutes[normalized] = nextBucket;
      }
      return { draftsByRoute: nextRoutes };
    });
  },

  clearRouteDraftsExcept: (activeRoutePath) => {
    const normalized = normalizeRoutePath(activeRoutePath);
    set((state) => {
      const keys = Object.keys(state.draftsByRoute);
      if (keys.length === 0) return state;
      const activeBucket = state.draftsByRoute[normalized];
      if (keys.length === 1 && keys[0] === normalized) return state;
      return {
        draftsByRoute: activeBucket ? { [normalized]: activeBucket } : {},
      };
    });
  },

  clearAllDrafts: () => set({ draftsByRoute: {} }),
}));
