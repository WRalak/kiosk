import * as SecureStore from 'expo-secure-store';

/** Kept only in the phone's keychain or keystore. */
const secret = (key: string) => ({
  get: () => SecureStore.getItemAsync(key),
  set: (value: string) =>
    SecureStore.setItemAsync(key, value, {
      keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY,
    }),
  clear: () => SecureStore.deleteItemAsync(key),
});
export const tokenStore = secret('kiosk.session');
export const deviceStore = secret('kiosk.device');
