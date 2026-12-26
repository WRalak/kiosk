import {
  ACTORS,
  ORDER_EVENT_KEYS,
  RISK_OUTCOME_KEYS,
  RISK_SUBJECTS,
  SHORTAGE_STATUSES,
  type RiskRuleKey,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { bigserial, boolean, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { country, list, money, recordId, ref, rules, stamps, when } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers } from './admin';
import { cases } from './care';
import { accounts } from './identity';
import { orders } from './marketplace';

const at = () =>
  when()
    .notNull()
    .$defaultFn(() => new Date());

/**
 * Everything that happened to an order, in order, and who did it. The database writes a row for every change of status
 * or payment, whichever part of the program made it, so none can be left out. Nothing here can be changed or removed.
 */
export const orderEvents = pgTable(
  'order_events',
  {
    id: recordId(),
    country: country(),
    orderId: ref(() => orders.id).notNull(),
    kind: text({ enum: ORDER_EVENT_KEYS }).notNull(),
    /** The status or payment status it moved to, or a few words. */
    value: text(),
    byKind: text({ enum: ACTORS }).notNull(),
    /** The account or the member of staff. Missing when the program did it by itself. */
    by: text(),
    /** How far the rider's phone was from where it should be. Where it was isn't kept here: that is somebody's door. */
    metres: integer(),
    at: at(),
    /** Counts up. Two steps can happen in the same millisecond, and still came one after the other. */
    seq: bigserial({ mode: 'number' }),
  },
  (t) => [...rules('order_events', t), index().on(t.orderId, t.at)],
);
/**
 * Something on an order that the shop turned out not to have, and what the customer decided. What was ordered and what
 * it cost stay as they were; this says what is different, and `off` is what the customer pays less.
 */
export const shortages = pgTable(
  'shortages',
  {
    id: recordId(),
    country: country(),
    orderId: ref(() => orders.id).notNull(),
    /** Which line of the order. */
    line: integer().notNull(),
    productId: text().notNull(),
    name: text().notNull(),
    qty: integer().notNull(),
    unitPrice: money().notNull(),
    offerId: text(),
    offerName: text(),
    offerPrice: money(),
    /** What comes off if it is left out, and if they take the other thing. Worked out when the shop asked. */
    offLeft: money().notNull(),
    offSwapped: money(),
    status: text({ enum: SHORTAGE_STATUSES }).notNull().default('asked'),
    off: money().notNull().default(0),
    askedBy: ref(() => accounts.id).notNull(),
    answeredAt: when(),
    ...stamps,
  },
  (t) => [
    ...rules('shortages', t, {
      some: sql`qty > 0`,
      offer: sql`num_nulls(offer_id, offer_name, offer_price, off_swapped) in (0, 4)`,
      swapped_for: sql`status <> 'swapped' or offer_id is not null`,
      never_dearer: sql`offer_price <= unit_price`,
      answered: sql`(status = 'asked') = (answered_at is null)`,
      off_as_agreed: sql`off = case status when 'left_out' then off_left when 'swapped' then off_swapped else 0 end`,
    }),
    uniqueIndex('shortages_one_a_line')
      .on(t.orderId, t.line)
      .where(sql`${t.status} <> 'withdrawn'`),
  ],
);
export const Shortage = model(shortages);
export type ShortageDoc = Doc<typeof shortages>;

export const OrderEvent = model(orderEvents, { appendOnly: 'What happened to an order' });
export type OrderEventDoc = Doc<typeof orderEvents>;

/** Every change of a price: from what, to what, when, and by whom. It stays when the product goes. */
export const priceChanges = pgTable(
  'price_changes',
  {
    id: recordId(),
    country: country(),
    businessId: text().notNull(),
    productId: text().notNull(),
    product: text().notNull(),
    /** `price`, `was`, or the size or extra it is about. */
    what: text().notNull(),
    before: money(),
    after: money(),
    /** Up by half or more. */
    jump: boolean().notNull().default(false),
    by: text().notNull(),
    at: at(),
  },
  (t) => [
    ...rules('price_changes', t),
    index().on(t.productId, t.at.desc()),
    index().on(t.businessId, t.at.desc()),
  ],
);
export const PriceChange = model(priceChanges, { appendOnly: 'The history of prices' });

export interface RiskSign {
  rule: RiskRuleKey;
  count: number;
  /** What it was noticed from when it was counted. */
  from: number;
  days: number;
  points: number;
}
/**
 * One person, shop, rider or member of staff that the signs together say is worth a look, with why. It changes nothing
 * for them. A person reads it and writes down what they made of it, and then it is history.
 */
export const riskAssessments = pgTable(
  'risk_assessments',
  {
    id: recordId(),
    country: country(),
    subjectKind: text({ enum: RISK_SUBJECTS }).notNull(),
    subjectId: text().notNull(),
    score: integer().notNull(),
    signs: list<RiskSign>(),
    /** When the signs were last counted and still there. */
    seenAt: at(),
    outcome: text({ enum: RISK_OUTCOME_KEYS }),
    note: text(),
    caseId: ref(() => cases.id),
    reviewedBy: ref(() => adminUsers.id),
    reviewedAt: when(),
    ...stamps,
  },
  (t) => [
    ...rules('risk_assessments', t, {
      score_range: sql`score between 0 and 100`,
      reviewed: sql`(outcome is null) = (reviewed_by is null) and (outcome is null) = (reviewed_at is null)`,
      why: sql`outcome is null or note is not null`,
      not_themselves: sql`subject_kind <> 'staff' or reviewed_by is null or reviewed_by <> subject_id`,
    }),
    uniqueIndex('risk_assessments_one_open')
      .on(t.subjectKind, t.subjectId)
      .where(sql`${t.outcome} is null`),
    index().on(t.score.desc()),
    index().on(t.subjectKind, t.subjectId, t.createdAt.desc()),
  ],
);
export const RiskAssessment = model(riskAssessments);
export type RiskAssessmentDoc = Doc<typeof riskAssessments>;
