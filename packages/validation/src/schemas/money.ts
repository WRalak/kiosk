import { PAYMENT_METHODS } from '@kiosk/shared-types';
import { z } from 'zod';
import { AD_PLACEMENTS, PLANS } from '../config';
import { isoDate, money, objectId } from './common';
import { businessCard } from './orders';

const signed = z.number().int();

// ---- Files ----

export const uploadBody = z.strictObject({
  purpose: z.enum(['document', 'product', 'proof', 'evidence']),
  contentType: z.enum(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']),
  size: z
    .number()
    .int()
    .min(1)
    .max(8 * 1024 * 1024, 'Choose a file under 8 MB'),
});
export const uploadResponse = z.object({ key: z.string(), url: z.string() });
export const fileKey = z.string().max(120);

// ---- Customer rewards ----

export const rewardsResponse = z.object({
  credit: money,
  referral: z.object({
    on: z.boolean(),
    code: z.string(),
    youGet: money,
    theyGet: money,
    minimumOrder: money,
    canEnterCode: z.boolean(),
    invited: z.number().int(),
    rewarded: z.number().int(),
  }),
  points: z.object({
    on: z.boolean(),
    balance: z.number().int(),
    pointValue: money,
    minimumRedeem: z.number().int(),
    shillingsPerPoint: z.number().int(),
    nextExpiry: isoDate.nullable(),
  }),
  history: z.array(
    z.object({
      id: z.string(),
      unit: z.enum(['credit', 'points']),
      change: signed,
      kind: z.string(),
      at: isoDate,
    }),
  ),
});
export type Rewards = z.infer<typeof rewardsResponse>;
export const useReferralBody = z.strictObject({ code: z.string().trim().toUpperCase().min(4).max(12) });
export const redeemBody = z.strictObject({ points: z.number().int().min(1).max(1_000_000) });

// ---- Business money ----

export const PERIODS = ['today', 'week', 'month'] as const;
export const periodQuery = z.strictObject({ period: z.enum(PERIODS).default('week') });
export const rangeQuery = z.strictObject({ from: isoDate.optional(), to: isoDate.optional() });

/** Every line that makes up what a business is paid. They always add up to `net`. */
export const businessStatement = z.object({
  orders: z.number().int(),
  productSales: money,
  discounts: money,
  commissionable: money,
  commission: money,
  deliveryKept: money,
  refunds: money,
  commissionReturned: money,
  cashKept: money,
  charges: money,
  corrections: signed,
  net: signed,
});
export type BusinessStatement = z.infer<typeof businessStatement>;

export const payoutView = z.object({
  id: objectId,
  gross: money,
  deductions: money,
  net: money,
  status: z.enum(['waiting', 'sending', 'unknown', 'failed', 'paid', 'cancelled']),
  destination: z.string(),
  reference: z.string().nullable(),
  periodFrom: isoDate.nullable(),
  periodTo: isoDate,
  paidAt: isoDate.nullable(),
});
export type PayoutView = z.infer<typeof payoutView>;

const chart = z.array(z.object({ day: z.string(), amount: money }));
export const businessFinance = z.object({
  period: z.enum(PERIODS),
  statement: businessStatement,
  commissionPct: z.number(),
  chart,
  owed: signed,
  onItsWay: money,
  paidOut: money,
  nextPayout: z.object({ day: z.string(), time: z.string(), minimum: money }),
  destination: z.string(),
});
export type BusinessFinance = z.infer<typeof businessFinance>;
export const payoutsResponse = z.object({ payouts: z.array(payoutView) });
export const payoutOrders = z.object({
  payout: payoutView,
  statement: businessStatement,
  orders: z.array(
    z.object({
      id: objectId,
      number: z.string(),
      at: isoDate,
      sales: money,
      discount: money,
      commissionPct: z.number(),
      commission: money,
      delivery: money,
      net: signed,
    }),
  ),
});

export const businessTransactions = z.object({
  transactions: z.array(
    z.object({
      id: objectId,
      receipt: z.string().nullable(),
      customer: z.string(),
      order: z.string(),
      amount: money,
      method: z.enum(PAYMENT_METHODS),
      at: isoDate,
      status: z.string(),
    }),
  ),
});
export const businessRefunds = z.object({
  refunds: z.array(
    z.object({
      id: objectId,
      /** Newer than the first apps. */
      orderId: objectId.optional(),
      order: z.string(),
      customer: z.string(),
      amount: money,
      reason: z.string(),
      status: z.string(),
      view: z.enum(['agrees', 'disagrees']).nullable(),
      yourPart: money,
      at: isoDate,
    }),
  ),
});
export const refundViewBody = z.strictObject({ view: z.enum(['agrees', 'disagrees']) });
export const supportBody = z.strictObject({
  message: z.string().trim().min(5).max(1000),
  orderId: objectId.optional(),
  dispute: z.boolean().default(false),
});

// ---- Growing a business ----

export const campaignBody = z.strictObject({
  placement: z.enum(AD_PLACEMENTS),
  title: z.string().trim().min(3).max(60),
  productId: objectId.optional(),
  startsAt: isoDate,
  days: z.number().int().min(1).max(90),
});
export const campaign = z.object({
  id: objectId,
  placement: z.enum(AD_PLACEMENTS),
  title: z.string(),
  startsAt: isoDate,
  endsAt: isoDate,
  budget: money,
  status: z.enum(['review', 'approved', 'refused', 'stopped']),
  note: z.string().nullable(),
  impressions: z.number().int(),
  clicks: z.number().int(),
});
export const growResponse = z.object({
  ads: z.object({
    on: z.boolean(),
    perDay: z.record(z.enum(AD_PLACEMENTS), money),
    campaigns: z.array(campaign),
  }),
  subscriptions: z.object({
    on: z.boolean(),
    current: z.enum(PLANS),
    renewsAt: isoDate.nullable(),
    plans: z.array(
      z.object({
        key: z.enum(PLANS),
        name: z.string(),
        price: money.nullable(),
        benefits: z.array(z.string()),
      }),
    ),
  }),
});
export const adsResponse = z.object({
  ads: z.array(
    z.object({ id: objectId, title: z.string(), business: businessCard, productId: objectId.nullable() }),
  ),
});
export const planBody = z.strictObject({ plan: z.enum(['free', 'growth', 'pro']) });

// ---- Rider money ----

export const riderEarnings = z.object({
  today: money,
  week: money,
  month: money,
  deliveriesToday: z.number().int(),
  deliveriesWeek: z.number().int(),
  chart,
  bonusesWeek: money,
  owed: signed,
  onItsWay: money,
  cashHeld: money,
  cashCollectedWeek: money,
  /** What a payout would send now: what is owed, less cash still held. */
  available: money,
  minimumPayout: money,
  payoutTime: z.string(),
  payouts: z.array(payoutView),
});
export type RiderEarnings = z.infer<typeof riderEarnings>;
export const cashInBody = z.strictObject({ amount: money.min(1) });
export const cashInResponse = z.object({
  id: objectId,
  status: z.enum(['pending', 'confirmed', 'failed', 'expired']),
  amount: money,
  simulated: z.boolean(),
});
