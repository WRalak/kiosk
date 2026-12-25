import { RECIPIENT_NOTICES, RISK_KIND_KEYS, RISK_OUTCOME_KEYS } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text } from 'drizzle-orm/pg-core';
import { country, point, recordId, ref, rules, stamps, together, when } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers } from './admin';
import { accounts } from './identity';
import { orders } from './marketplace';

const at = () =>
  when()
    .notNull()
    .$defaultFn(() => new Date());

/** People a customer orders for, each with the place it goes to. They need no account and never see this list. */
export const recipients = pgTable(
  'recipients',
  {
    id: recordId(),
    country: country(),
    accountId: ref(() => accounts.id).notNull(),
    name: text().notNull(),
    phone: text().notNull(),
    altPhone: text(),
    estate: text().notNull(),
    /** Copied from the estate's zone, as for an address. */
    city: text(),
    region: text(),
    street: text(),
    landmark: text().notNull(),
    building: text().notNull().default(''),
    house: text(),
    directions: text(),
    location: point(),
    /** False for someone entered for one order, who is removed once it is placed. */
    keep: boolean().notNull().default(true),
    lastUsedAt: when(),
    ...stamps,
  },
  (t) => [...rules('recipients', t), index().on(t.accountId)],
);
export const Recipient = model(recipients);
export type RecipientDoc = Doc<typeof recipients>;

/** What a delivery's details looked like before and after a change, with names and numbers partly hidden. */
export interface Details {
  name?: string;
  phone?: string;
  altPhone?: string;
  /** Which lines of the address, without what they say. */
  address?: string;
}
/** Every change to who receives an order or where. */
export const orderChanges = pgTable(
  'order_changes',
  {
    id: recordId(),
    country: country(),
    orderId: ref(() => orders.id).notNull(),
    /** The buyer's account, or a member of KIOSK's staff. */
    by: text().notNull(),
    byKind: text({ enum: ['customer', 'staff'] }).notNull(),
    /** How we knew it was them: signed in, a code to their own phone, or a staff sign-in. */
    verified: text({ enum: ['session', 'code', 'staff'] }).notNull(),
    /** What changed, such as "phone, landmark". */
    changed: text().notNull(),
    before: jsonb().$type<Details>().notNull(),
    after: jsonb().$type<Details>().notNull(),
    reason: text(),
    at: at(),
  },
  (t) => [...rules('order_changes', t), index().on(t.orderId, t.at.desc())],
);
export const OrderChange = model(orderChanges, { appendOnly: 'The history of a delivery’s details' });

/** Something about an order for another person that staff may want to look at. A sign, not proof. */
export const riskEvents = pgTable(
  'risk_events',
  {
    id: recordId(),
    country: country(),
    kind: text({ enum: RISK_KIND_KEYS }).notNull(),
    accountId: ref(() => accounts.id).notNull(),
    orderId: ref(() => orders.id),
    /** The recipient, as a keyed hash. */
    phoneHash: text(),
    /** Never a name, a number or an address. */
    detail: text().notNull().default(''),
    at: at(),
    outcome: text({ enum: RISK_OUTCOME_KEYS }),
    note: text(),
    reviewedBy: ref(() => adminUsers.id),
    reviewedAt: when(),
  },
  (t) => [
    ...rules('risk_events', t, { reviewed: together(t.outcome, t.reviewedBy, t.reviewedAt) }),
    index().on(t.country, t.at.desc()),
    index().on(t.accountId, t.at.desc()),
    index().on(t.orderId),
  ],
);
export const RiskEvent = model(riskEvents);

/** Each SMS to somebody who receives an order, and whether it went. The words and the number aren't kept. */
export const recipientNotices = pgTable(
  'recipient_notices',
  {
    id: recordId(),
    country: country(),
    orderId: ref(() => orders.id).notNull(),
    kind: text({ enum: RECIPIENT_NOTICES }).notNull(),
    /** Which recipient it was, if the buyer changed them. */
    version: integer().notNull(),
    sent: boolean().notNull(),
    at: at(),
  },
  (t) => [
    ...rules('recipient_notices', t, { version_from_one: sql`version >= 1` }),
    index().on(t.orderId, t.at),
  ],
);
export const RecipientNotice = model(recipientNotices);
