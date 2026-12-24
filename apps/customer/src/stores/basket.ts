import { onLeave } from '@kiosk/authentication';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import {
  addLine,
  emptyBasket,
  setQty,
  type BasketState,
  type Choices,
  type Line,
  type Shop,
} from '@/lib/basket';

interface BasketStore extends BasketState {
  add(shop: Shop, line: Line): void;
  setQty(key: string, qty: number): void;
  setInstructions(text: string): void;
  setCode(code: string): void;
  choose(choices: Choices): void;
  replace(basket: BasketState): void;
  clear(): void;
  /** The key for this checkout, made once and kept until the basket changes. */
  checkoutKey(): string;
}

export const useBasket = create<BasketStore>()(
  persist(
    (set, get) => ({
      ...emptyBasket,
      add: (shop, line) => set((s) => addLine(s, shop, line)),
      setQty: (key, qty) => set((s) => setQty(s, key, qty)),
      setInstructions: (instructions) => set({ instructions }),
      setCode: (code) => set({ code: code.trim().toUpperCase(), clientKey: null }),
      choose: (choices) => set((s) => ({ choices: { ...s.choices, ...choices } })),
      replace: (basket) => set(basket),
      clear: () => set(emptyBasket),
      checkoutKey: () => {
        const key = get().clientKey ?? Crypto.randomUUID();
        set({ clientKey: key });
        return key;
      },
    }),
    {
      name: 'kiosk.basket',
      storage: createJSONStorage(() => AsyncStorage),
      partialize: ({ shop, lines, instructions, code, clientKey, choices }) => ({
        shop,
        lines,
        instructions,
        code,
        clientKey,
        choices,
      }),
    },
  ),
);
onLeave(() => useBasket.getState().clear());
