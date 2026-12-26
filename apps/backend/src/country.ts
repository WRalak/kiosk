import { AsyncLocalStorage } from 'node:async_hooks';
import { HOME_COUNTRY, setHere, type Actor, type CountryCode } from '@kiosk/shared-types';

/**
 * Every piece of work belongs to one country, and the database models read it from here. A question about "all orders"
 * is then always about one country's orders, so money in two currencies can't be added up by forgetting a filter.
 * `null` means every country, which only a few jobs that look a record up by its own id may use.
 */
interface Working {
  country: CountryCode | null;
  /** Who this is being done for, as "rider:<id>". It goes on the record of an order, and decides nothing. */
  actor?: string | undefined;
}
const working = new AsyncLocalStorage<Working>();
export const countryNow = (): CountryCode => working.getStore()?.country ?? HOME_COUNTRY;
/** What every query is kept inside. `null` is every country. */
export const countryScope = (): CountryCode | null => {
  const store = working.getStore();
  return store ? store.country : HOME_COUNTRY;
};
export const actorNow = (): string | undefined => working.getStore()?.actor;
/** For the rest of this request, once the session says who it is. */
export function actAs(kind: Actor, id: string): void {
  const store = working.getStore();
  if (store) store.actor = `${kind}:${id}`;
}
setHere(countryNow);

export const inCountry = <T>(country: CountryCode, work: () => T): T =>
  working.run({ country, actor: actorNow() }, work);
export const acrossCountries = <T>(work: () => T): T =>
  working.run({ country: null, actor: actorNow() }, work);
/** For the rest of this request, once the session says whose it is. */
export function enterCountry(country: CountryCode): void {
  const store = working.getStore();
  if (store) store.country = country;
}

/** Counters are shared by all countries, so each country's own have its name in front. */
export const ownKey = (key: string): string =>
  countryNow() === HOME_COUNTRY ? key : `${countryNow()}:${key}`;
