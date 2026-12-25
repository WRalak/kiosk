import { PAYMENT_METHODS, PAYMENT_PROVIDERS, PRIORITIES, TICKET_TOPICS } from '@kiosk/shared-types';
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
    kind: text({ enum: ['complaint', 'cancelled', 'overpayment'] })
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
    kind: text({ enum: ['support', 'dispute', 'safety'] })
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
    ...stamps,
  },
  (t) => [
    ...rules('tickets', t),
    index().on(t.accountId),
    index().on(t.orderId),
    index().on(t.status, t.createdAt.desc()),
    index().on(t.ownerId),
  ],
);
export const Ticket = model(tickets);
export type TicketDoc = Doc<typeof tickets>;
