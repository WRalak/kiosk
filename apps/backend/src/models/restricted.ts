import { LICENCE_STATUSES, RESTRICTED_EVENTS } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { index, pgTable, text } from 'drizzle-orm/pg-core';
import { country, recordId, ref, rules, stamps, when } from '../database/columns';
import { model, type Doc } from '../database/model';
import { accounts } from './identity';
import { businesses, orders } from './marketplace';

/** A shop's licence to sell goods with a minimum age. A new one is a new row, so the old ones stay to be looked at. */
export const licences = pgTable(
  'licences',
  {
    id: recordId(),
    country: country(),
    businessId: ref(() => businesses.id).notNull(),
    /** What it is called where the shop is, as staff wrote it in the rules. */
    kind: text().notNull(),
    number: text().notNull(),
    issuer: text().notNull(),
    fileKey: text().notNull(),
    /** The end of the last day it is good for. */
    expiresAt: when().notNull(),
    status: text({ enum: LICENCE_STATUSES }).notNull().default('pending'),
    sentBy: ref(() => accounts.id).notNull(),
    /** Which terms the shop agreed to. */
    terms: text().notNull(),
    /** How staff checked it with whoever issued it, or why they said no. */
    note: text(),
    /** The member of staff's sign-in address, as in the audit log. */
    decidedBy: text(),
    decidedAt: when(),
    ...stamps,
  },
  (t) => [
    ...rules('licences', t, {
      checked: sql`status not in ('approved', 'expired', 'withdrawn') or (decided_by is not null and note is not null)`,
    }),
    index().on(t.businessId, t.status),
    index().on(t.country, t.status, t.expiresAt),
  ],
);
export const Licence = model(licences);
export type LicenceDoc = Doc<typeof licences>;

/** What happened with goods that have a minimum age: every sale, refusal, ID check and licence decision. */
export const restrictedEvents = pgTable(
  'restricted_events',
  {
    id: recordId(),
    country: country(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
    kind: text({ enum: RESTRICTED_EVENTS }).notNull(),
    businessId: ref(() => businesses.id),
    orderId: ref(() => orders.id),
    licenceId: ref(() => licences.id),
    /** An account's id, a member of staff's address, or `system:licences`. Never a name or a number. */
    by: text().notNull(),
    detail: text().notNull().default(''),
  },
  (t) => [
    ...rules('restricted_events', t),
    index().on(t.country, t.at.desc()),
    index().on(t.orderId),
    index().on(t.businessId, t.at.desc()),
  ],
);
export const RestrictedEvent = model(restrictedEvents, { appendOnly: 'Restricted sales history' });
