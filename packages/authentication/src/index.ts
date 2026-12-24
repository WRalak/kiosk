import type { Me } from '@kiosk/validation';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { session as wire, type Keys } from '@kiosk/api-client';
import { settleCountry } from '@kiosk/api-client/settings';
import { hangUp } from '@kiosk/api-client/live';
import { queryClient } from '@kiosk/api-client/query';
import { forgetSaved } from '@kiosk/api-client/saved';
import { forgetDrafts } from '@kiosk/utilities/draft';
import { deviceId } from './device';
import { tokenStore } from './token';

interface SessionState {
  /** The token has been read from the keychain and we know whether anyone is signed in. */
  ready: boolean;
  signedIn: boolean;
  me: Me | null;
  load(): Promise<void>;
  signIn(keys: Keys, me: Me): Promise<void>;
  setMe(me: Me): void;
  signOut(): Promise<void>;
}

const signedOut = { signedIn: false, me: null };

/** Both keys are kept together, so one is never saved without the other. */
const saveKeys = async ({ token, refreshToken }: Keys) => {
  await tokenStore.set(JSON.stringify({ token, refreshToken }));
  Object.assign(wire, { token, refreshToken });
};
function readKeys(saved: string | null): Keys | null {
  try {
    const { token, refreshToken } = JSON.parse(saved ?? '') as Partial<Keys>;
    return token && refreshToken ? { token, refreshToken } : null;
  } catch {
    return null;
  }
}

export const useSession = create<SessionState>()(
  persist(
    (set) => ({
      ready: false,
      ...signedOut,
      load: async () => {
        // A failed read (a restored phone, say) means signing in again, not a crash.
        const keys = readKeys(await tokenStore.get().catch(() => null));
        Object.assign(wire, { token: null, refreshToken: null, ...keys, save: saveKeys, device: deviceId });
        set(keys ? { ready: true, signedIn: true } : { ...signedOut, ready: true });
      },
      signIn: async (keys, me) => {
        await saveKeys(keys);
        settleCountry(me.phone);
        set({ signedIn: true, me });
      },
      setMe: (me) => set({ me }),
      signOut: async () => {
        Object.assign(wire, { token: null, refreshToken: null });
        set(signedOut);
        await tokenStore.clear();
      },
    }),
    {
      name: 'kiosk.session',
      storage: createJSONStorage(() => AsyncStorage),
      // Never the token: that stays in the keychain.
      partialize: ({ me }) => ({ me }),
    },
  ),
);

const leaving = new Set<() => unknown>();
/** Something this app keeps on the phone that must go when the person signs out. */
export const onLeave = (forget: () => unknown) => void leaving.add(forget);

/** Signs out on this phone and drops everything it had loaded. */
export async function leave(): Promise<void> {
  hangUp();
  await useSession.getState().signOut();
  queryClient.clear();
  await Promise.all([forgetSaved(), forgetDrafts(), ...[...leaving].map((forget) => forget())]);
}
