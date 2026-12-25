import { onLeave } from '@kiosk/authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** Where this phone is ordering to: a saved address, or just an estate for guests. */
interface PlaceState {
  estate: string;
  addressId: string | null;
  /** The saved address last in use, chosen or not. Only its id: the address and its pin never go in this storage. */
  seenId: string | null;
  /** Somebody this customer is ordering for. Only the id: who they are and where they live stays on the server. */
  recipientId: string | null;
  choose(place: { estate: string; addressId?: string }): void;
  sendTo(recipient: { id: string; estate: string }): void;
  /** Back to the customer's own address. */
  toMe(): void;
  forget(): void;
}
const FIRST = { estate: 'Bamburi', addressId: null, seenId: null, recipientId: null } as const;
export const usePlace = create<PlaceState>()(
  persist(
    (set) => ({
      ...FIRST,
      choose: ({ estate, addressId }) => set({ estate, addressId: addressId ?? null, recipientId: null }),
      sendTo: ({ id, estate }) => set({ recipientId: id, estate }),
      toMe: () => set({ recipientId: null }),
      forget: () => set(FIRST),
    }),
    { name: 'kiosk.place', storage: createJSONStorage(() => AsyncStorage) },
  ),
);
onLeave(() => usePlace.getState().forget());
