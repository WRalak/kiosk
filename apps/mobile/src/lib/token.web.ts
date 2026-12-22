/** The web version is a development preview only; nobody signs in with it for real. */
const kept = (key: string) => ({
  get: async () => sessionStorage.getItem(key),
  set: async (value: string) => sessionStorage.setItem(key, value),
  clear: async () => sessionStorage.removeItem(key),
});
export const tokenStore = kept('kiosk.session');
export const deviceStore = kept('kiosk.device');
