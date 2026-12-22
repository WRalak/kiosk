/** The web version is a development preview only; nobody signs in with it for real. */
const KEY = 'kiosk.session';
export const tokenStore = {
  get: async () => sessionStorage.getItem(KEY),
  set: async (token: string) => sessionStorage.setItem(KEY, token),
  clear: async () => sessionStorage.removeItem(KEY),
};
