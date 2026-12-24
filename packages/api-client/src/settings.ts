import {
  COUNTRIES,
  countryOfPhone,
  HOME_COUNTRY,
  setHere,
  type CountryCode,
  type Language,
} from '@kiosk/shared-types';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

/** What this phone is set to. It belongs to the phone, so signing out keeps it. */
interface Settings {
  country: CountryCode;
  language: Language;
  /** Small pictures, a drawn map instead of map tiles, and fewer checks for news. */
  saver: boolean;
  set(change: Partial<Pick<Settings, 'country' | 'language' | 'saver'>>): void;
}
export const useSettings = create<Settings>()(
  persist((set) => ({ country: HOME_COUNTRY, language: 'en', saver: false, set: (change) => set(change) }), {
    name: 'kiosk.settings',
    storage: createJSONStorage(() => AsyncStorage),
  }),
);
export const saving = () => useSettings.getState().saver;

// Money, numbers and times everywhere in the app follow this.
setHere(() => useSettings.getState().country);

/** An account belongs to its number's country, so signing in settles which one this is. */
export function settleCountry(phone: string): void {
  const country = countryOfPhone(phone);
  if (country && country !== useSettings.getState().country) useSettings.getState().set({ country });
}
export const homeCountry = COUNTRIES[HOME_COUNTRY];
