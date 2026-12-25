import { COUNTRY_CODES, LANGUAGE_CODES, LAUNCH_CHECKS, PAYMENT_METHODS, VEHICLES } from '@kiosk/shared-types';
import { z } from 'zod';
import { categoryKey, estate, isoDate, money, objectId } from './common';
import { categoryInfo, coordinates, quoteBody } from './orders';

const code = z.enum(COUNTRY_CODES);

/** What the apps need to know about where they are. Everything in it can be changed by staff without a new app. */
export const marketResponse = z.object({
  country: code,
  /** Countries KIOSK is open in, so the apps offer no others. */
  open: z.array(code),
  languages: z.array(z.enum(LANGUAGE_CODES)),
  paymentMethods: z.array(z.enum(PAYMENT_METHODS)),
  /** The kinds of shop customers see, in order. */
  categories: z.array(categoryKey),
  /** Every kind and what is under it, with its name and picture. */
  categoryList: z.array(categoryInfo),
  vehicles: z.array(z.enum(VEHICLES)),
  zones: z.array(
    z.object({ estate, city: z.string(), region: z.string(), lng: z.number(), lat: z.number() }),
  ),
});
export type Market = z.infer<typeof marketResponse>;

// ---- Group orders ----

const picks = quoteBody.shape.items.element;
export const groupBody = z.strictObject({ businessId: objectId });
export const groupCode = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[2-9A-HJ-NP-Z]{8}$/, 'Check the code'),
});
/** Everything one person wants. An empty list takes them out. */
export const groupItemsBody = z.strictObject({ items: z.array(picks).max(20) });
export const groupResponse = z.object({
  code: z.string(),
  businessId: objectId,
  businessName: z.string(),
  host: z.boolean(),
  hostName: z.string(),
  status: z.enum(['open', 'closed']),
  expiresAt: isoDate,
  people: z.array(
    z.object({
      name: z.string(),
      you: z.boolean(),
      items: z.array(
        z.object({
          productId: objectId,
          name: z.string(),
          variant: z.string().nullable(),
          addons: z.array(z.string()),
          note: z.string().nullable(),
          measurements: z.record(z.string(), z.string()).optional(),
          qty: z.number().int(),
          /** Today's price for this line. The real one is worked out when the order is placed. */
          total: money,
        }),
      ),
      total: money,
    }),
  ),
  total: money,
});
export type Group = z.infer<typeof groupResponse>;

// ---- Console: countries ----

export const adminCountry = z.object({
  code,
  name: z.string(),
  currency: z.string(),
  home: z.boolean(),
  open: z.boolean(),
  methods: z.array(z.object({ method: z.enum(PAYMENT_METHODS), on: z.boolean(), ready: z.boolean() })),
  checks: z.array(
    z.object({
      check: z.enum(LAUNCH_CHECKS),
      signed: z.object({ by: z.string(), at: isoDate, note: z.string() }).nullable(),
    }),
  ),
  legal: z.array(z.string()),
  /** What is still in the way, in words. */
  needed: z.array(z.string()),
});
export const adminCountries = z.object({ countries: z.array(adminCountry) });
export const signCheckBody = z.strictObject({
  check: z.enum(LAUNCH_CHECKS),
  /** What was looked at, and where the proof is kept. */
  note: z.string().trim().min(10, 'Say what you checked and where the proof is').max(500),
});
export const openCountryBody = z.strictObject({ open: z.boolean() });
export const staffCountriesBody = z.strictObject({
  countries: z.array(code).min(1).max(COUNTRY_CODES.length),
});

export const newZoneBody = z.strictObject({
  estate,
  city: z.string().trim().min(2).max(60),
  region: z.string().trim().min(2).max(60),
  ...coordinates.shape,
  halfKm: z.number().min(0.3).max(20).default(1.3),
  deliveryFee: money.default(0),
});
