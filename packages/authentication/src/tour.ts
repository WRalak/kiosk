import AsyncStorage from '@react-native-async-storage/async-storage';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/**
 * Whether this phone has seen the first pages. It isn't about an account and isn't a secret, so it stays when someone logs
 * out, and they come back to the sign-in instead of the pictures.
 */
export const useTourSeen = create<{ seen: boolean }>()(
  persist((): { seen: boolean } => ({ seen: false }), {
    name: 'kiosk.tour',
    storage: createJSONStorage(() => AsyncStorage),
  }),
);
export const tourSeen = () => useTourSeen.setState({ seen: true });

/** How the first pages end. Opened again from Account, they go back there and change nothing. */
export function useTourEnd() {
  const router = useRouter();
  const again = useLocalSearchParams<{ again?: string }>().again === '1';
  return {
    again,
    /** `on` is where the last button leads, on top of the first page. */
    end: (on?: '/auth/phone') => {
      if (again) return router.canGoBack() ? router.back() : router.replace('/');
      tourSeen();
      router.replace('/');
      if (on) router.push(on);
    },
  };
}
