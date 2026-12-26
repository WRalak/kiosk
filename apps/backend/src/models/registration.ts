import {
  APPLICANTS,
  APPLICATION_KINDS,
  APPLICATION_STATUSES,
  ROLES,
  type DocumentType,
} from '@kiosk/shared-types';
import type { RegistrationForm } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { country, created, list, recordId, ref, rules, stamps, when, words } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers } from './admin';
import { accounts } from './identity';
import { businesses, riders } from './marketplace';

export interface SentFile {
  type: DocumentType;
  fileKey: string;
  at: Date;
}

/**
 * What someone filled in to become a business or a rider, and where that stands. It never opens a role: only an
 * approved `role_grants` row does, which `services/applications.ts` changes together with this.
 */
export const applications = pgTable(
  'applications',
  {
    id: recordId(),
    country: country(),
    /** What the applicant quotes, such as KB-7F3K9Q2M. */
    reference: text().notNull().unique(),
    accountId: ref(() => accounts.id).notNull(),
    role: text({ enum: APPLICANTS }).notNull(),
    /** `change` holds new details of someone approved. The old ones stay in force until staff approve it. */
    kind: text({ enum: APPLICATION_KINDS }).notNull().default('registration'),
    status: text({ enum: APPLICATION_STATUSES }).notNull().default('draft'),
    /** The page they were on, to go on from there. */
    step: integer().notNull().default(0),
    form: jsonb()
      .$type<RegistrationForm>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    documents: list<SentFile>('at'),
    /** The ID number, encrypted, and a keyed hash of it that finds the same number on another registration. */
    idSealed: text(),
    idHash: text(),
    /** What staff asked to be put right. */
    asked: words(),
    /** The last thing staff told the applicant. */
    note: text(),
    submittedAt: when(),
    reviewerId: ref(() => adminUsers.id),
    reviewStartedAt: when(),
    decidedBy: ref(() => adminUsers.id),
    decidedAt: when(),
    businessId: ref(() => businesses.id),
    riderId: ref(() => riders.id),
    ...stamps,
  },
  (t) => [
    ...rules('applications', t),
    unique().on(t.accountId, t.role, t.kind),
    // One person, one registration of each kind, even when two are sent at the same moment.
    uniqueIndex('applications_one_id')
      .on(t.country, t.role, t.idHash)
      .where(sql`kind = 'registration' and status not in ('draft', 'rejected')`),
    index().on(t.role, t.status, t.submittedAt),
    index().on(t.idHash),
    index().on(t.businessId),
    index().on(t.riderId),
  ],
);
export const Application = model(applications);
export type ApplicationDoc = Doc<typeof applications>;

/** Every step a registration took, who took it and when. */
export const applicationEvents = pgTable(
  'application_events',
  {
    id: recordId(),
    country: country(),
    applicationId: ref(() => applications.id).notNull(),
    from: text({ enum: APPLICATION_STATUSES }),
    to: text({ enum: APPLICATION_STATUSES }).notNull(),
    byKind: text({ enum: ['applicant', 'staff', 'system'] }).notNull(),
    /** The email of a member of staff. Empty for the applicant. */
    by: text(),
    /** What the applicant was told. */
    note: text(),
    /** For staff only, such as what was checked. */
    detail: text(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [...rules('application_events', t), index().on(t.applicationId, t.at)],
);
export const ApplicationEvent = model(applicationEvents, { appendOnly: 'The history of a registration' });

/** Messages kept in the app, for whoever turned notifications off or missed one. */
export const notices = pgTable(
  'notices',
  {
    id: recordId(),
    country: country(),
    accountId: ref(() => accounts.id).notNull(),
    /** The app that shows it. */
    app: text({ enum: ROLES }).notNull(),
    title: text().notNull(),
    body: text().notNull(),
    path: text(),
    readAt: when(),
    ...created,
  },
  (t) => [
    ...rules('notices', t),
    index().on(t.accountId, t.app, t.createdAt.desc()),
    index().on(t.createdAt),
  ],
);
export const Notice = model(notices, { expires: ['createdAt', 180 * 86_400] });
