import {
  COUNTRIES,
  COUNTRY_CODES,
  HOME_COUNTRY,
  here,
  LAUNCH_CHECKS,
  type CountryCode,
  type LaunchCheck,
  type PaymentMethod,
} from '@kiosk/shared-types';
import type { ConfigKey } from '@kiosk/validation';
import type { ClientSession } from 'mongoose';
import type { Deps } from '../app';
import { countryNow, inCountry } from '../country';
import { ApiError } from '../http/errors';
import { Zone } from '../models/commerce';
import { ConfigVersion } from '../models/finance';
import { CountryState } from '../models/ops';
import { configAt } from './config';
import { gatewayFor } from './gateways';

const KEEP = 15_000;
let known: { at: number; codes: CountryCode[] } | undefined;
export const forgetCountries = (): void => void (known = undefined);

/** Open countries, home first. Kept for a few seconds, because every request asks. */
export async function openCountries(): Promise<CountryCode[]> {
  if (!known || Date.now() - known.at > KEEP) {
    const open = await CountryState.find({ open: true }).distinct('_id');
    known = { at: Date.now(), codes: COUNTRY_CODES.filter((c) => c === HOME_COUNTRY || open.includes(c)) };
  }
  return known.codes;
}

/** Runs repeating work once for each open country, each with its own settings, clock and money. */
export async function inEachCountry(work: () => Promise<unknown>): Promise<void> {
  for (const country of await openCountries()) await inCountry(country, work);
}

export const notOpen = (country: CountryCode) =>
  new ApiError(403, 'COUNTRY_CLOSED', `KIOSK isn’t open in ${COUNTRIES[country].name} yet.`);

/** Ways to pay that staff have switched on and that can really take money here. */
export async function paymentMethods(deps: Deps): Promise<PaymentMethod[]> {
  const { methods, cashOnDelivery } = await configAt('checkout');
  const country = here();
  return [
    ...methods.filter((m) => {
      const provider = country.payments[m];
      // Test builds without a key pretend, and say so on the screen. Production never does.
      return provider && (deps.env.KIOSK_ENV !== 'production' || gatewayFor(deps, provider));
    }),
    ...(cashOnDelivery && 'cash' in country.payments ? (['cash'] as const) : []),
  ];
}

/** Prices written for Kenya mean nothing in another currency, so each country must set its own. */
const OWN_PRICES: ConfigKey[] = ['delivery', 'serviceFee', 'riderPay', 'deliveryMargin', 'checkout', 'costs'];
OWN_PRICES.push('settlements', 'referral', 'loyalty', 'languages');

/** Everything still in the way of opening the country being worked in, in words. Empty means it can open. */
export async function stillNeeded(deps: Deps): Promise<string[]> {
  const country = here();
  const [state, set, zones, checkout] = await Promise.all([
    CountryState.findById(country.code),
    ConfigVersion.distinct('key'),
    Zone.countDocuments({ active: true }),
    configAt('checkout'),
  ]);
  const signed = new Set(state?.checks.map((c) => c.check));
  const unset = country.code === HOME_COUNTRY ? [] : OWN_PRICES.filter((k) => !set.includes(k));
  // A way to pay this country doesn't have is never offered there, so only the others need a provider.
  const unready = checkout.methods.filter((m) => {
    const provider = country.payments[m];
    return provider && !gatewayFor(deps, provider);
  });
  return [
    ...LAUNCH_CHECKS.filter((c) => !signed.has(c)).map((c) => `Sign the ${c} check`),
    ...(unset.length ? [`Set these in ${country.currency.code}: ${unset.join(', ')}`] : []),
    ...(unready.length ? [`Set up the payment provider for: ${unready.join(', ')}`] : []),
    ...(checkout.methods.some((m) => country.payments[m]) ? [] : ['Switch on a way to pay by phone or card']),
    ...(zones ? [] : ['Add at least one delivery zone']),
  ];
}

export async function signCheck(check: LaunchCheck, note: string, by: string, session: ClientSession) {
  const _id = countryNow();
  await CountryState.updateOne({ _id }, { $setOnInsert: { open: false } }, { upsert: true, session });
  await CountryState.updateOne({ _id }, { $pull: { checks: { check } } }, { session });
  await CountryState.updateOne(
    { _id },
    { $push: { checks: { check, note, by, at: new Date() } } },
    { session },
  );
}

export async function setOpen(deps: Deps, open: boolean, by: string, session: ClientSession) {
  const country = countryNow();
  if (country === HOME_COUNTRY) throw new ApiError(409, 'HOME', 'The home country is always open.');
  if (open) {
    const needed = await stillNeeded(deps);
    if (needed.length) throw new ApiError(409, 'NOT_READY', `Not ready yet. ${needed.join('. ')}.`);
  }
  await CountryState.updateOne(
    { _id: country },
    { $set: { open, ...(open && { openedAt: new Date(), openedBy: by }) } },
    { session, upsert: true },
  );
}
