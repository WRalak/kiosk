import {
  APPEALS,
  AT_FAULT,
  DISPUTE_CATEGORY_KEYS,
  DISPUTE_DECISION_KEYS,
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  PRIORITIES,
  TICKET_TOPICS,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { anything, country, currency, money, recordId, ref, rules, stamps, when } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers } from './admin';
import { accounts } from './identity';
import { orders, riders } from './marketplace';

export const payments = pgTable(
  'payments',
  {
    id: recordId(),
    country: country(),
    /** Missing when money arrived that matches no order; staff match it in the admin console. */
    orderId: ref((): AnyPgColumn => orders.id),
    /** Set when a rider is handing in cash by M-Pesa. */
    riderId: ref((): AnyPgColumn => riders.id),
    provider: text({ enum: PAYMENT_PROVIDERS }).notNull().default('mpesa'),
    method: text({ enum: PAYMENT_METHODS }).notNull().default('mpesa'),
    currency: currency(),
    phone: text(),
    amount: money().notNull(),
    /** What the provider calls this payment. */
    checkoutRequestId: text().notNull().unique(),
    /** The provider's own page, for cards, bank transfers and USSD. */
    checkoutUrl: text(),
    merchantRequestId: text(),
    mpesaReceipt: text().unique(),
    status: text({ enum: ['pending', 'confirmed', 'failed', 'expired'] })
      .notNull()
      .default('pending'),
    resultCode: text(),
    rawCallback: anything(),
    verifiedAt: when(),
    lastCheckedAt: when(),
    /** Staff sent it back to whoever paid it. */
    returned: boolean(),
    /** No money moves. Development, staging and store reviewers only. */
    simulated: boolean().notNull().default(false),
    simulatedOutcome: text({ enum: ['paid', 'wrong_pin'] }),
    ...stamps,
  },
  (t) => [
    ...rules('payments', t),
    // One prompt at a time per order.
    uniqueIndex('payments_one_pending')
      .on(t.orderId)
      .where(sql`${t.status} = 'pending'`),
    index().on(t.orderId, t.createdAt.desc()),
    index().on(t.riderId, t.createdAt.desc()),
    index().on(t.status, t.createdAt),
    index().on(t.country, t.createdAt.desc()),
  ],
);
export const Payment = model(payments);
export type PaymentDoc = Doc<typeof payments>;

export const refunds = pgTable(
  'refunds',
  {
    id: recordId(),
    country: country(),
    orderId: ref((): AnyPgColumn => orders.id).notNull(),
    amount: money().notNull(),
    reason: text().notNull(),
    status: text({ enum: ['requested', 'approved', 'declined', 'paid'] })
      .notNull()
      .default('requested'),
    /** Complaints are about delivered orders. The others return money for goods that were never delivered. */
    kind: text({ enum: ['complaint', 'cancelled', 'overpayment', 'left_out'] })
      .notNull()
      .default('complaint'),
    borneBy: text({ enum: ['business', 'kiosk'] }),
    /** What the business said about it. */
    businessView: text({ enum: ['agrees', 'disagrees'] }),
    businessPart: money().notNull().default(0),
    commissionBack: money().notNull().default(0),
    /** The member of staff who asked for the customer. They can't be the one who decides. */
    askedBy: ref((): AnyPgColumn => adminUsers.id),
    decidedBy: ref((): AnyPgColumn => adminUsers.id),
    note: text(),
    ...stamps,
  },
  (t) => [...rules('refunds', t), index().on(t.orderId), index().on(t.status, t.createdAt.desc())],
);
export const Refund = model(refunds);
export type RefundDoc = Doc<typeof refunds>;

export const tickets = pgTable(
  'tickets',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    orderId: ref((): AnyPgColumn => orders.id),
    message: text().notNull(),
    kind: text({ enum: ['support', 'dispute', 'safety', 'appeal'] })
      .notNull()
      .default('support'),
    role: text({ enum: ['customer', 'business', 'rider'] })
      .notNull()
      .default('customer'),
    status: text({ enum: ['open', 'resolved'] })
      .notNull()
      .default('open'),
    outcome: text(),
    owner: text(),
    reply: text(),
    resolvedBy: text(),
    /** Where an open ticket is: new, waiting for them to answer, or passed up. */
    stage: text({ enum: ['open', 'pending', 'escalated'] })
      .notNull()
      .default('open'),
    priority: text({ enum: PRIORITIES }).notNull().default('normal'),
    topic: text({ enum: TICKET_TOPICS }),
    ownerId: ref((): AnyPgColumn => adminUsers.id),
    firstReplyAt: when(),
    resolvedAt: when(),
    reopened: integer().notNull().default(0),
    /** What they quote when they call. Disputes and appeals have one. */
    reference: text().unique(),
    category: text({ enum: DISPUTE_CATEGORY_KEYS }),
    /** KIOSK asked this person for their side of somebody else's dispute. */
    sideOf: ref((): AnyPgColumn => tickets.id),
    /** What an appeal is about, and the dispute it is about when it is one. */
    appealAbout: text({ enum: APPEALS }),
    appealOf: ref((): AnyPgColumn => tickets.id),
    /** Who made the decision that is appealed. They can't be the one who looks at it again. */
    madeBy: ref((): AnyPgColumn => adminUsers.id),
    decision: text({ enum: DISPUTE_DECISION_KEYS }),
    atFault: text({ enum: AT_FAULT }),
    decidedBy: ref((): AnyPgColumn => adminUsers.id),
    ...stamps,
  },
  (t) => [
    ...rules('tickets', t, {
      decided: sql`kind not in ('dispute', 'appeal') or status = 'open' or decision is not null`,
      appeal: sql`(kind = 'appeal') = (appeal_about is not null)`,
      appeal_of: sql`(appeal_about is not distinct from 'dispute') = (appeal_of is not null)`,
      second_look: sql`kind <> 'appeal' or made_by is null or decided_by is null or made_by <> decided_by`,
    }),
    // The same complaint about the same order is one dispute, however many times it is sent.
    uniqueIndex('tickets_one_dispute')
      .on(t.accountId, t.orderId, t.category)
      .where(sql`${t.kind} = 'dispute' and ${t.status} = 'open' and ${t.sideOf} is null`),
    // A decision is looked at again once.
    uniqueIndex('tickets_one_appeal').on(t.appealOf),
    uniqueIndex('tickets_one_appeal_open')
      .on(t.accountId, t.role, t.appealAbout)
      .where(sql`${t.kind} = 'appeal' and ${t.status} = 'open' and ${t.appealOf} is null`),
    index().on(t.sideOf),
    index().on(t.accountId),
    index().on(t.orderId),
    index().on(t.status, t.createdAt.desc()),
    index().on(t.ownerId),
  ],
);
export const Ticket = model(tickets);
export type TicketDoc = Doc<typeof tickets>;

/** Photos and papers sent with a dispute. The files are private, and what was sent can't be taken back or swapped. */
export const ticketFiles = pgTable(
  'ticket_files',
  {
    id: recordId(),
    country: country(),
    ticketId: ref(() => tickets.id).notNull(),
    fileKey: text().notNull().unique(),
    contentType: text().notNull(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [...rules('ticket_files', t), index().on(t.ticketId, t.at)],
);
export const TicketFile = model(ticketFiles, { appendOnly: 'Evidence in a dispute' });
