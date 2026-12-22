import { create } from 'zustand';

/** Whether the rider agreed to share location for this spell online. It starts off every time the app opens. */
export const useSharing = create<{ on: boolean; set: (on: boolean) => void }>((set) => ({
  on: false,
  set: (on) => set({ on }),
}));
