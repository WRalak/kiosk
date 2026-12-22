import type { Me, Role } from '@kiosk/shared';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { session as wire } from '@/lib/api';
import { deviceId } from '@/lib/device';
import { tokenStore } from '@/lib/token';

interface SessionState {
  /** The token has been read from the keychain and we know whether anyone is signed in. */
  ready: boolean;
  signedIn: boolean;
  me: Me | null;
  /** What the person chose on the welcome screen, followed once they've signed in. */
  intent: Role;
  /** Where to go after signing in, for example back to the basket. */
  returnTo: string | null;
  /** Guests have seen the welcome screen and started browsing. */
  browsing: boolean;
  lastScreen: Partial<Record<Role, string>>;
  load(): Promise<void>;
  signIn(token: string, me: Me): Promise<void>;
  setMe(me: Me): void;
  signOut(): Promise<void>;
  set(patch: Partial<Pick<SessionState, 'intent' | 'returnTo' | 'browsing'>>): void;
  remember(role: Role, path: string): void;
}

const signedOut = { signedIn: false, me: null, lastScreen: {}, returnTo: null, intent: 'customer' as Role };

export const useSession = create<SessionState>()(
  persist(
    (set, get) => ({
      ready: false,
      browsing: false,
      ...signedOut,
      load: async () => {
        // A failed read (a restored phone, say) means signing in again, not a crash.
        const token = await tokenStore.get().catch(() => null);
        wire.token = token;
        wire.device = deviceId;
        set(token ? { ready: true, signedIn: true } : { ...signedOut, ready: true });
      },
      signIn: async (token, me) => {
        wire.token = token;
        await tokenStore.set(token);
        set({ signedIn: true, me });
      },
      setMe: (me) => set({ me }),
      signOut: async () => {
        wire.token = null;
        set({ ...signedOut, browsing: false });
        await tokenStore.clear();
      },
      set,
      remember: (role, path) => {
        if (get().lastScreen[role] !== path) set({ lastScreen: { ...get().lastScreen, [role]: path } });
      },
    }),
    {
      name: 'kiosk.session',
      storage: createJSONStorage(() => AsyncStorage),
      // Never the token: that stays in the keychain.
      partialize: ({ me, browsing, lastScreen }) => ({ me, browsing, lastScreen }),
    },
  ),
);

export const useRole = (): Role =>
  useSession((s) => (s.signedIn ? (s.me?.activeRole ?? 'customer') : 'customer'));
