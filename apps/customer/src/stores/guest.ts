import { onLeave } from '@kiosk/authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

interface Guest {
  /** Has seen the welcome page and started browsing without an account. */
  browsing: boolean;
  /** Where to go after signing in, for example back to the basket. */
  returnTo: string | null;
}
export const useGuest = create<Guest>()(
  persist((): Guest => ({ browsing: false, returnTo: null }), {
    name: 'kiosk.guest',
    storage: createJSONStorage(() => AsyncStorage),
    partialize: ({ browsing }) => ({ browsing }),
  }),
);
onLeave(() => useGuest.setState({ browsing: false, returnTo: null }));
