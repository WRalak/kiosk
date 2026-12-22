import { z } from 'zod';
import {
  BUSINESS_STATUSES,
  CATEGORY_KEYS,
  DELIVERY_MODES,
  ESTATES,
  GRANT_STATUSES,
  ROLES,
  STAFF_PERMISSIONS,
  STAFF_ROLES,
  VEHICLES,
} from '../constants';
import { isoDate, objectId, phoneInput, timeOfDay } from './common';

export const requestOtpBody = z.strictObject({ phone: phoneInput });
export const requestOtpResponse = z.object({ phone: z.string(), resendAfter: z.number().int() });

export const verifyOtpBody = z.strictObject({
  phone: phoneInput,
  code: z.string().regex(/^\d{6}$/, 'Enter the 6-digit code'),
  device: z.string().trim().max(120).optional(),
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
  roles: z.array(grant),
});
export type Me = z.infer<typeof meResponse>;

export const verifyOtpResponse = z.object({
  token: z.string(),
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
    till: z.string().regex(/^\d{5,7}$/, 'Enter a Till or Paybill number'),
    kraPin: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[AP]\d{9}[A-Z]$/, 'A KRA PIN looks like A123456789B'),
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
  })
  .refine((r) => (r.vehicle === 'bicycle') === !r.plate, {
    path: ['plate'],
    message: 'Motorbikes and tuk-tuks need a plate; bicycles don’t have one',
  });

export const applicationBody = z.discriminatedUnion('role', [businessApplication, riderApplication]);
export type ApplicationInput = z.infer<typeof applicationBody>;
