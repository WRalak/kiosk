/**
 * While developing, "localhost" on a real phone is the phone itself. Expo tells the app where it was loaded from, which
 * is the same computer the API runs on, so that address is used in its place. A finished app has no such address.
 */
export function onThisComputer(url: string, loadedFrom: string | undefined): string {
  const host = /^(\d{1,3}(?:\.\d{1,3}){3})(?::\d+)?$/.exec(loadedFrom ?? '')?.[1];
  return host && host !== '127.0.0.1' ? url.replace(/^http:\/\/localhost(?=[:/]|$)/, `http://${host}`) : url;
}
