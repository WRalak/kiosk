import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface Sharing {
  /** Whether the rider agreed to share location for this spell online. Going offline ends it. */
  on: boolean;
  /** Positions aren't getting through at the moment. */
  stuck: boolean;
  /** Another app on this phone makes up where it is, so nobody can follow it. */
  fake: boolean;
  set: (on: boolean) => void;
  setStuck: (stuck: boolean) => void;
  setFake: (fake: boolean) => void;
}
/** The choice is kept when the app closes, so someone who said no isn't shared after opening it again. */
export const useSharing = create<Sharing>()(
  persist(
    (set) => ({
      on: false,
      stuck: false,
      fake: false,
      set: (on) => set({ on, stuck: false, fake: false }),
      setStuck: (stuck) => set({ stuck }),
      setFake: (fake) => set({ fake }),
    }),
    {
      name: 'kiosk.sharing',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ on }) => ({ on }),
    },
  ),
);
