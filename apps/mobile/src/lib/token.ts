import * as SecureStore from 'expo-secure-store';

const KEY = 'kiosk.session';
/** The session token lives only in the phone's keychain or keystore. */
export const tokenStore = {
  get: () => SecureStore.getItemAsync(KEY),
  set: (token: string) =>
    SecureStore.setItemAsync(KEY, token, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    }),
  clear: () => SecureStore.deleteItemAsync(KEY),
};
