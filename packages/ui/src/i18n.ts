import type { Language } from '@kiosk/shared-types';
import { useSettings } from '@kiosk/api-client/settings';
import { shared } from './words';
import { sharedSw } from './words.sw';

export type SharedKey = keyof typeof shared;
type Values = Record<string, string | number>;
const words = new Map<string, string>(Object.entries(shared));
/** Other languages. Any word missing here is shown in English, never as a gap. */
const others: Partial<Record<Language, Map<string, string>>> = { sw: new Map(Object.entries(sharedSw)) };

/** t('otp.sentTo', { phone }) fills in {phone}. */
export function t(key: SharedKey, values: Values = {}): string {
  // A word the server added after this app was built shows as itself instead of breaking the page.
  return (others[useSettings.getState().language]?.get(key) ?? words.get(key) ?? key).replace(
    /\{(\w+)\}/g,
    (whole, name: string) => (name in values ? String(values[name]) : whole),
  );
}

/**
 * Adds one app's own words, and returns a `t` that knows them. A word with a shared name replaces the shared
 * one, so each app can say it its own way.
 */
export function addWords<K extends string>(own: Record<K, string>, sw: Partial<Record<K, string>> = {}) {
  for (const [key, text] of Object.entries<string>(own)) {
    words.set(key, text);
    // A word this app says its own way must not fall back to the shared translation.
    others.sw!.delete(key);
  }
  for (const [key, text] of Object.entries(sw)) others.sw!.set(key, text as string);
  return t as (key: SharedKey | K, values?: Values) => string;
}
