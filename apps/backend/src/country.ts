import { AsyncLocalStorage } from 'node:async_hooks';
import { HOME_COUNTRY, setHere, COUNTRY_CODES, type CountryCode } from '@kiosk/shared-types';
import type { Aggregate, Query, Schema } from 'mongoose';

/**
 * Every piece of work belongs to one country, and the database models read it from here. A question about "all orders"
 * is then always about one country's orders, so money in two currencies can't be added up by forgetting a filter.
 * `null` means every country, which only a few jobs that look a record up by its own id may use.
 */
const working = new AsyncLocalStorage<{ country: CountryCode | null }>();
export const countryNow = (): CountryCode => working.getStore()?.country ?? HOME_COUNTRY;
const scope = (): CountryCode | null => {
  const store = working.getStore();
  return store ? store.country : HOME_COUNTRY;
};
setHere(countryNow);

export const inCountry = <T>(country: CountryCode, work: () => T): T => working.run({ country }, work);
export const acrossCountries = <T>(work: () => T): T => working.run({ country: null }, work);
/** For the rest of this request, once the session says whose it is. */
export function enterCountry(country: CountryCode): void {
  const store = working.getStore();
  if (store) store.country = country;
}

/** Counters are shared by all countries, so each country's own have its name in front. */
export const ownKey = (key: string): string =>
  countryNow() === HOME_COUNTRY ? key : `${countryNow()}:${key}`;

export const countryField = {
  country: { type: String, enum: COUNTRY_CODES, required: true, default: countryNow },
} as const;

/** Records written before there were countries have none, and are Kenya's. History is never rewritten to say so. */
const only = (country: CountryCode) => (country === HOME_COUNTRY ? { $in: [country, null] } : country);

/** Keeps every query on this collection inside the country being worked in. */
export function perCountry(schema: Schema): void {
  schema.pre(
    [
      'find',
      'findOne',
      'countDocuments',
      'distinct',
      'updateOne',
      'updateMany',
      'deleteOne',
      'deleteMany',
      'replaceOne',
      'findOneAndUpdate',
      'findOneAndDelete',
      'findOneAndReplace',
    ],
    { query: true, document: false },
    function (this: Query<unknown, unknown>) {
      const country = scope();
      if (country && !('country' in this.getFilter())) void this.where({ country: only(country) } as never);
    },
  );
  schema.pre('aggregate', function (this: Aggregate<unknown>) {
    const country = scope();
    if (country) this.pipeline().unshift({ $match: { country: only(country) } });
  });
}
