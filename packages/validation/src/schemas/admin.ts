import { z } from 'zod';
import {
  ADMIN_ROLES,
  ADMIN_SECTIONS,
  CATEGORY_KEYS,
  DOCUMENT_TYPES,
  ESTATES,
  GRANT_STATUSES,
  VEHICLES,
} from '@kiosk/shared-types';
import { isoDate, objectId } from './common';

export const adminSignInBody = z.strictObject({
  email: z.email().max(254).toLowerCase(),
  password: z.string().min(1).max(200),
  code: z.string().regex(/^\d{6}$/),
});
export const adminUser = z.object({
  id: objectId,
  email: z.string(),
  name: z.string(),
  role: z.enum(ADMIN_ROLES),
  sections: z.array(z.enum(ADMIN_SECTIONS)),
});
export const adminSignInResponse = z.object({ token: z.string(), expiresAt: isoDate, user: adminUser });

export const applicationsQuery = z.strictObject({
  role: z.enum(['business', 'rider']),
  status: z.enum(GRANT_STATUSES).default('pending'),
});
export const adminApplication = z.object({
  id: objectId,
  role: z.enum(['business', 'rider']),
  status: z.enum(GRANT_STATUSES),
  submittedAt: isoDate,
  applicant: z.object({ name: z.string(), phone: z.string() }),
  /** The business or rider the documents belong to. */
  subjectId: objectId,
  documents: z.array(z.enum(DOCUMENT_TYPES)),
  missing: z.array(z.enum(DOCUMENT_TYPES)),
  note: z.string().nullable(),
  business: z
    .object({
      name: z.string(),
      category: z.enum(CATEGORY_KEYS),
      estate: z.enum(ESTATES),
      landmark: z.string(),
      till: z.string(),
      kraPin: z.string(),
    })
    .nullable(),
  rider: z
    .object({ vehicle: z.enum(VEHICLES), plate: z.string().nullable(), estate: z.enum(ESTATES) })
    .nullable(),
});
export const applicationsResponse = z.object({ applications: z.array(adminApplication) });

export const decisionBody = z.discriminatedUnion('decision', [
  z.strictObject({ decision: z.literal('approve') }),
  z.strictObject({
    decision: z.literal('reject'),
    note: z.string().trim().min(5, 'Say what to fix; the applicant sees this').max(300),
  }),
]);
export const decisionResponse = z.object({ id: objectId, status: z.enum(GRANT_STATUSES) });
