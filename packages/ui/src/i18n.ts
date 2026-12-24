import { shared } from './words';

export type SharedKey = keyof typeof shared;
type Values = Record<string, string | number>;
const words = new Map<string, string>(Object.entries(shared));

/** t('otp.sentTo', { phone }) fills in {phone}. */
export function t(key: SharedKey, values: Values = {}): string {
  // A word the server added after this app was built shows as itself instead of breaking the page.
  return (words.get(key) ?? key).replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in values ? String(values[name]) : whole,
  );
}

/**
 * Adds one app's own words, and returns a `t` that knows them. A word with a shared name replaces the shared
 * one, so each app can say it its own way.
 */
export function addWords<K extends string>(own: Record<K, string>) {
  for (const [key, text] of Object.entries<string>(own)) words.set(key, text);
  return t as (key: SharedKey | K, values?: Values) => string;
}
