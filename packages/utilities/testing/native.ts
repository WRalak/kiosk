/** The phone's keychain, in memory. */
export const vault = new Map<string, string>();
export const AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY = 1;
export const getItemAsync = async (k: string) => vault.get(k) ?? null;
export const setItemAsync = async (k: string, v: string) => void vault.set(k, v);
export const deleteItemAsync = async (k: string) => void vault.delete(k);

export const randomUUID = () => crypto.randomUUID();
export const getNetworkStateAsync = async () => ({ isConnected: true, isInternetReachable: true });
export const addNetworkStateListener = () => ({ remove() {} });
export const useIsFocused = () => true;
export const AppState = { addEventListener: () => ({ remove() {} }) };
export const Platform = { OS: 'android' };
