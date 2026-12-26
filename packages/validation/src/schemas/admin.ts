import { z } from 'zod';
import { categoryInfo } from './orders';
import {
  COUNTRY_CODES,
  ADMIN_LIMITS,
  ADMIN_POWER_KEYS,
  ADMIN_SECTIONS,
  DASHBOARDS,
} from '@kiosk/shared-types';
import { isoDate, objectId } from './common';

export const adminSignInBody = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(200),
  /** Only a development API with ADMIN_SKIP_CODE lets anyone in without it. */
  code: z
    .string()
    .regex(/^\d{6}$/)
    .optional(),
});
export const adminSetUpBody = adminSignInBody.omit({ code: true });
/** `email` is whether a forgotten password can be replaced by email. */
export const adminWays = z.object({ code: z.boolean(), email: z.boolean() });
export const adminSetUpResponse = z.object({ key: z.string(), url: z.string() });
export const adminUser = z.object({
  id: objectId,
  email: z.string(),
  name: z.string(),
  role: z.string(),
  roleName: z.string(),
  phone: z.string().nullable(),
  /** What they may look at, and which of it they may change. */
  sections: z.array(z.enum(ADMIN_SECTIONS)),
  manage: z.array(z.enum(ADMIN_SECTIONS)),
  powers: z.array(z.enum(ADMIN_POWER_KEYS)),
  /** What they can't do anywhere: make, edit or delete. */
  without: z.array(z.enum(ADMIN_LIMITS)),
  /** The dashboard their role opens, which also decides their menu. */
  dashboard: z.enum(DASHBOARDS),
  /** The countries this person may work in. */
  countries: z.array(z.enum(COUNTRY_CODES)),
});
/** With the country being looked at, which every page of the console needs. */
export const adminMe = adminUser.extend({
  /** Problems open now that this person may see, and requests waiting for a second person. */
  alerts: z.number().int(),
  requests: z.number().int(),
  country: z.enum(COUNTRY_CODES),
  zones: z.array(z.object({ estate: z.string(), region: z.string(), lng: z.number(), lat: z.number() })),
  /** Registrations that wait for this person's kind of staff. */
  applications: z.object({ business: z.number().int(), rider: z.number().int() }),
  /** Every kind of shop, so the console can call each by its name. */
  categories: z.array(categoryInfo),
});
export type AdminUser = z.infer<typeof adminMe>;
export const adminSignInResponse = z.object({ token: z.string(), expiresAt: isoDate, user: adminUser });
