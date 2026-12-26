import { z } from 'zod';
import {
  BUSINESS_STATUSES,
  DELIVERY_MODES,
  DOCUMENT_TYPES,
  hasMotor,
  GRANT_STATUSES,
  ROLES,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  VEHICLES,
  here,
  LANGUAGE_CODES,
} from '@kiosk/shared-types';
import { categoryKey, isoDate, objectId, phoneInput, timeOfDay, estate } from './common';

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
  language: z.enum(LANGUAGE_CODES),
  /** Said yes to offers and news. Off until they do. */
  marketing: z.boolean().default(false),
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
    /** Messages KIOSK sends are in this language, once a person has checked the translation. */
    language: z.enum(LANGUAGE_CODES).optional(),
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

export const sentDocuments = z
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

const inKenya = () => here().code === 'KE';
export const tillNumber = z
  .string()
  .trim()
  .refine((v) => (inKenya() ? /^\d{5,7}$/ : /^[\w +-]{4,30}$/).test(v), 'Enter a Till or Paybill number');
export const taxNumber = z
  .string()
  .trim()
  .toUpperCase()
  .refine(
    (v) => (inKenya() ? /^[AP]\d{9}[A-Z]$/ : /^[A-Z0-9-]{6,20}$/).test(v),
    'A KRA PIN looks like A123456789B',
  );
export const plateNumber = z
  .string()
  .trim()
  .toUpperCase()
  .refine(
    (v) => (inKenya() ? /^[A-Z]{3,4} ?\d{3}[A-Z]$/ : /^[A-Z0-9 -]{4,12}$/).test(v),
    'Enter a plate like KMFA 123B',
  );
/** Kenya's ID and Maisha cards have 6 to 9 digits. */
export const nationalId = z
  .string()
  .trim()
  .toUpperCase()
  .transform((v) => v.replace(/[\s-]/g, ''))
  .refine((v) => (inKenya() ? /^\d{6,9}$/ : /^[A-Z0-9]{5,20}$/).test(v), 'Enter the number on the ID');
export const pinPoint = z.strictObject({
  lng: z.number().min(-26).max(58),
  lat: z.number().min(-35).max(38),
});

/** Strict objects: a client that sends status, businessId or commission is refused, not ignored. */
export const businessApplication = z
  .strictObject({
    role: z.literal('business'),
    name: z.string().trim().min(2).max(80),
    category: categoryKey,
    subcategories: z.array(categoryKey).max(12).default([]),
    estate,
    landmark: z.string().trim().min(3).max(160),
    location: pinPoint.optional(),
    opensAt: timeOfDay,
    closesAt: timeOfDay,
    deliveryModes: z.array(z.enum(DELIVERY_MODES)).min(1).max(DELIVERY_MODES.length),
    /** For customers with an order; it can be a shop line. */
    phone: phoneInput,
    /** Where the shop is paid: a Till or Paybill in Kenya, a wallet or bank account number elsewhere. */
    till: tillNumber,
    tillKind: z.enum(['till', 'paybill']).default('till'),
    kraPin: taxNumber,
    documents: sentDocuments,
  })
  .refine((b) => b.opensAt !== b.closesAt, { path: ['closesAt'], message: 'Choose different times' });

export const riderApplication = z
  .strictObject({
    role: z.literal('rider'),
    vehicle: z.enum(VEHICLES),
    plate: plateNumber.optional(),
    estate,
    documents: sentDocuments,
  })
  .refine((r) => hasMotor(r.vehicle) === Boolean(r.plate), {
    path: ['plate'],
    message: 'A vehicle with a motor needs a plate',
  });

export const applicationBody = z.discriminatedUnion('role', [businessApplication, riderApplication]);
export type ApplicationInput = z.infer<typeof applicationBody>;
