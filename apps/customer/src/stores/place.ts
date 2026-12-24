import { onLeave } from '@kiosk/authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Where this phone is ordering to: a saved address, or just an estate for guests. */
interface PlaceState {
  estate: string;
  addressId: string | null;
  choose(place: { estate: string; addressId?: string }): void;
  forget(): void;
}
const FIRST = { estate: 'Bamburi', addressId: null } as const;
export const usePlace = create<PlaceState>()(
  persist(
    (set) => ({
      ...FIRST,
      choose: ({ estate, addressId }) => set({ estate, addressId: addressId ?? null }),
      forget: () => set(FIRST),
    }),
    { name: 'kiosk.place', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
onLeave(() => usePlace.getState().forget());
