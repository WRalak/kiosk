import { PAYMENT_PROVIDERS } from '@kiosk/shared-types';
import { AD_PLACEMENTS, CONFIG_KEYS, PLANS } from '@kiosk/validation';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  anything,
  country,
  created,
  currency,
  decimal,
  money,
  recordId,
  ref,
  rules,
  signed,
  stamps,
  when,
} from '../database/columns';
import { model, type Doc } from '../database/model';
import { accounts } from './identity';
import { businesses, categories, orders, products, riders } from './marketplace';
import { payments, refunds } from './payments';

/** One version of one group of settings. The newest that has started is in force. */
export const configVersions = pgTable(
  'config_versions',
  {
    id: recordId(),
    country: country(),
    key: text({ enum: CONFIG_KEYS }).notNull(),
    value: anything().notNull(),
    effectiveFrom: when().notNull(),
    note: text(),
    by: text().notNull(),
    ...created,
  },
  (t) => [...rules('config_versions', t), index().on(t.country, t.key, t.effectiveFrom.desc(), t.id.desc())],
);
export const ConfigVersion = model(configVersions, { appendOnly: 'Settings history' });

/** A commission rate for everyone, one category or one business. Rates are added, never edited. */
export const commissionRules = pgTable(
  'commission_rules',
  {
    id: recordId(),
    country: country(),
    category: ref((): AnyPgColumn => categories.key),
    businessId: ref((): AnyPgColumn => businesses.id),
    pct: decimal().notNull(),
    kind: text({ enum: ['standard', 'promotional'] })
      .notNull()
      .default('standard'),
    effectiveFrom: when().notNull(),
    /** Only promotional rates end; then the standard one applies again. */
    effectiveTo: when(),
    note: text(),
    by: text().notNull(),
    ...created,
  },
  (t) => [
    ...rules('commission_rules', t, { pct_range: sql`pct between 0 and 100` }),
    index().on(t.effectiveFrom.desc(), t.id.desc()),
  ],
);
export const CommissionRule = model(commissionRules, { appendOnly: 'Commission history' });

export const LEDGER_ACCOUNTS = {
  mpesa: 'asset',
  airtel: 'asset',
  mtn: 'asset',
  paystack: 'asset',
  bank: 'asset',
  rider_cash: 'asset',
  customer_deposits: 'liability',
  unmatched_receipts: 'liability',
  business_payable: 'liability',
  rider_payable: 'liability',
  payouts_in_transit: 'liability',
  refunds_payable: 'liability',
  customer_credit: 'liability',
  ads_prepaid: 'liability',
  order_clearing: 'liability',
  owner_funds: 'equity',
  commission_revenue: 'revenue',
  delivery_revenue: 'revenue',
  service_fee_revenue: 'revenue',
  ad_revenue: 'revenue',
  subscription_revenue: 'revenue',
  rider_cost: 'expense',
  promotion_cost: 'expense',
  delivery_subsidy_cost: 'expense',
  referral_cost: 'expense',
  loyalty_cost: 'expense',
  refund_loss: 'expense',
  payment_cost: 'expense',
  operating_expense: 'expense',
} as const;
/** Where payouts leave from. */
export const PAID_FROM = ['mpesa', 'airtel', 'mtn', 'paystack', 'bank'] as const;
export type LedgerAccount = keyof typeof LEDGER_ACCOUNTS;
const ACCOUNTS = Object.keys(LEDGER_ACCOUNTS) as [LedgerAccount, ...LedgerAccount[]];

export const LEDGER_TYPES = [
  'customer_payment',
  'sale',
  'commission',
  'delivery_fee',
  'service_fee',
  'promotion',
  'credit_used',
  'rider_earning',
  'delivery_subsidy',
  'refund',
  'payout',
  'cash_handed_in',
  'referral_reward',
  'loyalty_reward',
  'ad_payment',
  'subscription_payment',
  'processing_fee',
  'operating_expense',
  'transfer',
  'correction',
] as const;
export type LedgerType = (typeof LEDGER_TYPES)[number];

/**
 * Double-entry book. Each row moves one amount from a credit account to a debit account, so debits and
 * credits are equal by construction. Mistakes are fixed with a reversing row.
 */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: recordId(),
    country: country(),
    /** Built from what happened (for example `sale:<order>`), so nothing can be posted twice. */
    key: text().notNull().unique(),
    type: text({ enum: LEDGER_TYPES }).notNull(),
    debit: text({ enum: ACCOUNTS }).notNull(),
    credit: text({ enum: ACCOUNTS }).notNull(),
    amount: money().notNull(),
    currency: currency(),
    status: text({ enum: ['posted'] })
      .notNull()
      .default('posted'),
    at: when().notNull(),
    /** A staff email, or `system:<process>`. */
    actor: text().notNull(),
    reference: text().notNull(),
    orderId: ref((): AnyPgColumn => orders.id),
    businessId: ref((): AnyPgColumn => businesses.id),
    riderId: ref((): AnyPgColumn => riders.id),
    accountId: ref((): AnyPgColumn => accounts.id),
    reverses: ref((): AnyPgColumn => ledgerEntries.id).unique(),
    /** Test money: kept out of every report and payout. */
    simulated: boolean().notNull().default(false),
    meta: anything().$type<Record<string, unknown>>(),
  },
  (t) => [
    ...rules('ledger_entries', t, {
      amount_positive: sql`amount > 0`,
      two_accounts: sql`debit <> credit`,
    }),
    index().on(t.country, t.at.desc()),
    index().on(t.businessId, t.at.desc()),
    index().on(t.riderId, t.at.desc()),
    index().on(t.orderId),
    index().on(t.debit),
    index().on(t.credit),
  ],
);
export const LedgerEntry = model(ledgerEntries, { appendOnly: 'The ledger' });

const OPEN_PAYOUT = ['waiting', 'sending', 'unknown', 'failed'] as const;
export const payouts = pgTable(
  'payouts',
  {
    id: recordId(),
    country: country(),
    payeeType: text({ enum: ['business', 'rider', 'customer'] }).notNull(),
    /** A business, a rider or an account, as `payeeType` says. The one link the database can't check. */
    payeeId: text().notNull(),
    refundId: ref((): AnyPgColumn => refunds.id).unique(),
    /** Unmatched money going back to its sender. */
    paymentId: ref((): AnyPgColumn => payments.id).unique(),
    periodFrom: when(),
    periodTo: when().notNull(),
    gross: money().notNull(),
    /** Cash a rider still holds is kept back from their pay. */
    deductions: money().notNull().default(0),
    net: money().notNull(),
    channel: text({ enum: ['b2c', 'till', 'paybill'] }).notNull(),
    /** Whose account the money leaves. Only M-Pesa is sent by KIOSK itself; a person sends the rest and records it. */
    provider: text({ enum: [...PAYMENT_PROVIDERS, 'bank'] })
      .notNull()
      .default('mpesa'),
    currency: currency(),
    destination: text().notNull(),
    status: text({ enum: [...OPEN_PAYOUT, 'paid', 'cancelled'] })
      .notNull()
      .default('waiting'),
    preparedBy: text().notNull(),
    approvedBy: text(),
    /** Sent to Safaricom with each try, so the same try can never pay twice. */
    requestId: text(),
    conversationId: text(),
    mpesaRef: text().unique(),
    failure: text(),
    attempts: integer().notNull().default(0),
    sentAt: when(),
    paidAt: when(),
    simulated: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [
    ...rules('payouts', t, { net_positive: sql`net > 0`, adds_up: sql`net = gross - deductions` }),
    // At most one payout on its way to each payee.
    uniqueIndex('payouts_one_open')
      .on(t.payeeId)
      .where(
        sql`${t.status} in ('waiting', 'sending', 'unknown', 'failed') and ${t.payeeType} in ('business', 'rider')`,
      ),
    index().on(t.requestId),
    index().on(t.status, t.createdAt.desc()),
    index().on(t.payeeType, t.payeeId, t.createdAt.desc()),
  ],
);
export const Payout = model(payouts);
export type PayoutDoc = Doc<typeof payouts>;

export const referrals = pgTable(
  'referrals',
  {
    id: recordId(),
    country: country(),
    referrerId: ref((): AnyPgColumn => accounts.id).notNull(),
    friendId: ref((): AnyPgColumn => accounts.id)
      .notNull()
      .unique(),
    /** Keyed hash: one referral per phone, even if the account is deleted and made again. */
    phoneHash: text().notNull().unique(),
    status: text({ enum: ['waiting', 'rewarded', 'held', 'refused'] })
      .notNull()
      .default('waiting'),
    reason: text(),
    orderId: ref((): AnyPgColumn => orders.id),
    rewardedAt: when(),
    ...stamps,
  },
  (t) => [...rules('referrals', t, { two_people: sql`referrer_id <> friend_id` }), index().on(t.referrerId)],
);
export const Referral = model(referrals);

/** KIOSK credit: spent on orders, never paid out as cash. */
export const creditMoves = pgTable(
  'credit_moves',
  {
    id: recordId(),
    country: country(),
    key: text().notNull().unique(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    change: signed().notNull(),
    kind: text({ enum: ['referral', 'loyalty', 'order', 'returned', 'goodwill'] }).notNull(),
    orderId: ref((): AnyPgColumn => orders.id),
    ...created,
  },
  (t) => [...rules('credit_moves', t), index().on(t.accountId)],
);
export const CreditMove = model(creditMoves, { appendOnly: 'Credit history' });

/** Points are kept in lots, so the oldest are used first and each lot expires on its own date. */
export const pointLots = pgTable(
  'point_lots',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    orderId: ref((): AnyPgColumn => orders.id)
      .notNull()
      .unique(),
    earned: integer().notNull(),
    remaining: integer().notNull(),
    expiresAt: when().notNull(),
    ...stamps,
  },
  (t) => [
    ...rules('point_lots', t, {
      earned_positive: sql`earned > 0`,
      remaining_range: sql`remaining between 0 and earned`,
    }),
    index().on(t.accountId, t.expiresAt),
  ],
);
export const PointLot = model(pointLots);

export const pointMoves = pgTable(
  'point_moves',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    change: integer().notNull(),
    kind: text({ enum: ['earned', 'redeemed', 'expired', 'refunded'] }).notNull(),
    orderId: ref((): AnyPgColumn => orders.id),
    ...created,
  },
  (t) => [...rules('point_moves', t), index().on(t.accountId)],
);
export const PointMove = model(pointMoves, { appendOnly: 'Points history' });

export const campaigns = pgTable(
  'campaigns',
  {
    id: recordId(),
    country: country(),
    businessId: ref((): AnyPgColumn => businesses.id).notNull(),
    productId: text().references((): AnyPgColumn => products.id, { onDelete: 'set null' }),
    placement: text({ enum: AD_PLACEMENTS }).notNull(),
    title: text().notNull(),
    startsAt: when().notNull(),
    endsAt: when().notNull(),
    /** Paid up front from the business's KIOSK balance. */
    budget: money().notNull(),
    status: text({ enum: ['review', 'approved', 'refused', 'stopped'] })
      .notNull()
      .default('review'),
    note: text(),
    impressions: integer().notNull().default(0),
    clicks: integer().notNull().default(0),
    /** Its money has been booked as earned. */
    settled: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [
    ...rules('campaigns', t, { budget_positive: sql`budget > 0` }),
    index().on(t.businessId),
    index().on(t.status, t.placement, t.startsAt, t.endsAt),
  ],
);
export const Campaign = model(campaigns);

/** One view or click per person per hour, so refreshing a screen can't inflate the numbers. */
export const adEvents = pgTable(
  'ad_events',
  { id: recordId(), key: text().notNull().unique(), at: when().notNull() },
  (t) => [index().on(t.at)],
);
export const AdEvent = model(adEvents, { expires: ['at', 7 * 86_400] });

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: recordId(),
    country: country(),
    businessId: ref((): AnyPgColumn => businesses.id)
      .notNull()
      .unique(),
    plan: text({ enum: PLANS }).notNull().default('free'),
    price: money().notNull().default(0),
    renewsAt: when(),
    status: text({ enum: ['active', 'cancelling'] })
      .notNull()
      .default('active'),
    ...stamps,
  },
  (t) => rules('subscriptions', t),
);
export const Subscription = model(subscriptions);
