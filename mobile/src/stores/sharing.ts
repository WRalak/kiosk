import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface Sharing {
  /** Whether the rider agreed to share location for this spell online. Going offline ends it. */
  on: boolean;
  /** Positions aren't getting through at the moment. */
  stuck: boolean;
  set: (on: boolean) => void;
  setStuck: (stuck: boolean) => void;
}
/** The choice is kept when the app closes, so someone who said no isn't shared after opening it again. */
export const useSharing = create<Sharing>()(
  persist(
    (set) => ({
      on: false,
      stuck: false,
      set: (on) => set({ on, stuck: false }),
      setStuck: (stuck) => set({ stuck }),
    }),
    {
      name: 'kiosk.sharing',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ on }) => ({ on }),
    },
  ),
);
