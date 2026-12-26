import {
  ACTORS,
  ORDER_EVENT_KEYS,
  RISK_OUTCOME_KEYS,
  RISK_SUBJECTS,
  type RiskRuleKey,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, uniqueIndex } from 'drizzle-orm/pg-core';
import { country, list, money, recordId, ref, rules, stamps, when } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers } from './admin';
import { cases } from './care';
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
  },
  (t) => [...rules('order_events', t), index().on(t.orderId, t.at)],
);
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
