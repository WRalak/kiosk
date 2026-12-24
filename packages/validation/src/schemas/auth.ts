import { z } from 'zod';
import {
  BUSINESS_STATUSES,
  CATEGORY_KEYS,
  DELIVERY_MODES,
  DOCUMENT_TYPES,
  ESTATES,
  GRANT_STATUSES,
  ROLES,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  VEHICLES,
} from '@kiosk/shared-types';
import { isoDate, objectId, phoneInput, timeOfDay } from './common';

export const requestOtpBody = z.strictObject({ phone: phoneInput });
export const requestOtpResponse = z.object({ phone: z.string(), resendAfter: z.number().int() });

export const verifyOtpBody = z.strictObject({
  phone: phoneInput,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  device: z.string().trim().max(120).optional(),
  /**
   * Which of the three apps is signing in. The session then works for that app's role only, for as long as it
   * lives. It never opens a role: that still takes an approved application, checked on every request.
   */
  app: z.enum(ROLES).optional(),
});

const grant = z.object({
  role: z.enum(ROLES),
  status: z.enum(GRANT_STATUSES),
  /** Why an application was not approved. */
  note: z.string().nullable(),
  business: z
    .object({
      id: objectId,
      name: z.string(),
      status: z.enum(BUSINESS_STATUSES),
      staffRole: z.enum(STAFF_ROLES),
      permissions: z.array(z.enum(STAFF_PERMISSIONS)),
    })
    .nullable(),
});

export const meResponse = z.object({
  id: objectId,
  phone: z.string(),
  name: z.string(),
  email: z.string().nullable(),
  activeRole: z.enum(ROLES),
  /** Whether this app, on this phone, gets push notifications. */
  push: z.boolean(),
  roles: z.array(grant),
});
export type Me = z.infer<typeof meResponse>;

const keys = z.object({
  /** Sent with every request. Works for minutes, not weeks. */
  token: z.string(),
  /** Swapped for a new pair when `token` runs out. Each works once. */
  refreshToken: z.string(),
});
export const refreshBody = z.strictObject({ refreshToken: z.string().regex(/^[\w-]{20,100}$/) });
export const refreshResponse = keys;
export const logoutOthersResponse = z.object({ ok: z.literal(true), signedOut: z.number().int() });

export const verifyOtpResponse = keys.extend({
  expiresAt: isoDate,
  isNew: z.boolean(),
  me: meResponse,
});

const personName = z.string().trim().min(2, 'Enter your name').max(80);

export const updateMeBody = z
  .strictObject({
    name: personName.optional(),
    email: z
      .union([z.email().max(254), z.literal('')])
      .nullable()
      .optional()
      .transform((v) => (v === '' ? null : v)),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), 'Nothing to change');

export const switchRoleBody = z.strictObject({ role: z.enum(ROLES) });

export const deleteAccountBody = z.strictObject({ confirmPhone: phoneInput });
export const deleteAccountResponse = z.object({ ok: z.literal(true), purgeAfter: isoDate });

const documents = z
  .array(z.strictObject({ type: z.enum(DOCUMENT_TYPES), key: z.string().max(120) }))
  .max(8)
  .refine((d) => new Set(d.map((x) => x.type)).size === d.length, 'Send each document once')
  .default([]);
export const pushTokenBody = z.strictObject({
  token: z
    .string()
    .regex(/^Expo(nent)?PushToken\[[\w-]{10,80}\]$/)
    .nullable(),
});

/** Strict objects: a client that sends status, businessId or commission is refused, not ignored. */
export const businessApplication = z
  .strictObject({
    role: z.literal('business'),
    name: z.string().trim().min(2).max(80),
    category: z.enum(CATEGORY_KEYS),
    estate: z.enum(ESTATES),
    landmark: z.string().trim().min(3).max(160),
    location: z.strictObject({ lng: z.number().min(33).max(42), lat: z.number().min(-5).max(6) }).optional(),
    opensAt: timeOfDay,
    closesAt: timeOfDay,
    deliveryModes: z.array(z.enum(DELIVERY_MODES)).min(1).max(DELIVERY_MODES.length),
    /** For customers with an order; it can be a shop line. */
    phone: phoneInput,
    till: z.string().regex(/^\d{5,7}$/, 'Enter a Till or Paybill number'),
    tillKind: z.enum(['till', 'paybill']).default('till'),
    kraPin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[AP]\d{9}[A-Z]$/, 'A KRA PIN looks like A123456789B'),
    documents,
  })
  .refine((b) => b.opensAt !== b.closesAt, { path: ['closesAt'], message: 'Choose different times' });

export const riderApplication = z
  .strictObject({
    role: z.literal('rider'),
    vehicle: z.enum(VEHICLES),
    plate: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3,4} ?\d{3}[A-Z]$/, 'Enter a plate like KMFA 123B')
      .optional(),
    estate: z.enum(ESTATES),
    documents,
  })
  .refine((r) => (r.vehicle === 'bicycle') === !r.plate, {
    path: ['plate'],
    message: 'Motorbikes and tuk-tuks need a plate; bicycles don’t have one',
  });

export const applicationBody = z.discriminatedUnion('role', [businessApplication, riderApplication]);
export type ApplicationInput = z.infer<typeof applicationBody>;
