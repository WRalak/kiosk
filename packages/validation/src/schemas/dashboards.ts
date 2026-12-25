import {
  ADMIN_SECTIONS,
  CATEGORY_KEYS,
  INCIDENT_LEVELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  RIDER_STATUSES,
  SUBJECTS,
} from '@kiosk/shared-types';
import { z } from 'zod';
import { isoDate, money, objectId } from './common';
import { TRACKING_STAGES } from './live';

const count = z.number().int();
const signed = z.number().int();
const place = z.object({ lng: z.number(), lat: z.number() });

// ---- Right now ----

/** Null where this person may not see the figure. */
const figure = count.nullable();
export const adminProblem = z.object({
  /** The same while the problem lasts, so a list can keep its place. */
  key: z.string(),
  level: z.enum(INCIDENT_LEVELS),
  title: z.string(),
  detail: z.string(),
  /** The record to open. Null for trouble that belongs to no single record. */
  subject: z.object({ kind: z.enum(SUBJECTS), id: z.string(), label: z.string() }).nullable(),
  section: z.enum(ADMIN_SECTIONS),
  since: isoDate,
});
export const adminNow = z.object({
  at: isoDate,
  figures: z.object({
    ordersToday: figure,
    activeDeliveries: figure,
    pendingOrders: figure,
    ridersOnline: figure,
    ridersAvailable: figure,
    businessesOpen: figure,
    customersActive: figure,
    gmvToday: figure,
    revenueToday: signed.nullable(),
    failedPayments: figure,
  }),
  problems: z.array(adminProblem),
  /** The orders that moved last, without the customer. Null for staff who can't open orders. */
  orders: z
    .array(
      z.object({
        id: objectId,
        number: z.string(),
        business: z.string(),
        rider: z.string(),
        status: z.enum(ORDER_STATUSES),
        changedAt: isoDate,
      }),
    )
    .nullable(),
});
export type AdminNow = z.infer<typeof adminNow>;
export type AdminProblem = z.infer<typeof adminProblem>;

// ---- One rider on the map ----

export const adminRiderNow = z.object({
  id: objectId,
  name: z.string(),
  /** Part of the number. The rest is behind `/v1/admin/reveal`. */
  phone: z.string(),
  vehicle: z.string(),
  plate: z.string().nullable(),
  status: z.enum(RIDER_STATUSES),
  suspended: z.boolean(),
  /** When their phone last sent a position. */
  seenAt: isoDate.nullable(),
  current: z
    .object({
      orderId: objectId,
      order: z.string(),
      stage: z.enum(TRACKING_STAGES),
      pickup: z.string(),
      destination: z.string(),
      startedAt: isoDate.nullable(),
      etaMinutes: count.nullable(),
      /** By road, roughly. Null without a recent position. */
      kmLeft: z.number().nullable(),
      dueAt: isoDate,
      late: z.boolean(),
      /** Stops after this one on the same trip. */
      more: count,
    })
    .nullable(),
  previous: z
    .object({ at: isoDate, from: z.string(), to: z.string(), status: z.string(), earnings: money })
    .nullable(),
  earnedToday: signed,
  earnedWeek: signed,
  deliveredToday: count,
});
export type AdminRiderNow = z.infer<typeof adminRiderNow>;

// ---- Dashboards ----

const periods = z.object({ today: signed, week: signed, month: signed });
export const adminFinanceNow = z.object({
  at: isoDate,
  /** Goods the customers bought. Most of it belongs to the shops. */
  gmv: periods,
  orders: periods,
  /** KIOSK's own money. */
  own: z.object({
    commission: periods,
    serviceFees: periods,
    otherIncome: periods,
    deliveryFees: periods,
    riderPay: periods,
    deliveryMargin: periods,
    processing: periods,
    /** Promotions, referrals, loyalty and refunds that KIOSK paid for. */
    givenAway: periods,
    netRevenue: periods,
    expenses: periods,
    result: periods,
  }),
  /** What customers paid, by where it arrived. */
  collected: z.array(z.object({ key: z.string(), label: z.string(), amounts: periods })),
  /** What left KIOSK. */
  sent: z.object({ businesses: periods, riders: periods, refunds: periods }),
  /** Other people's money that KIOSK holds now. */
  owed: z.object({
    businesses: signed,
    riders: signed,
    onTheWay: signed,
    refunds: signed,
    credit: signed,
    unmatched: signed,
  }),
  /** Where the money is now. */
  held: z.array(z.object({ key: z.string(), label: z.string(), amount: signed })),
  checks: z.object({
    balanced: z.boolean(),
    /** Problems the hourly check found. */
    ledgerProblems: count,
    checkedAt: isoDate.nullable(),
    paymentsWaiting: count,
    unmatched: count,
    refundsToDecide: count,
    payoutsToApprove: count,
    payoutsFailed: count,
  }),
});
export type AdminFinanceNow = z.infer<typeof adminFinanceNow>;

const lateOrder = z.object({
  id: objectId,
  number: z.string(),
  business: z.string(),
  status: z.enum(ORDER_STATUSES),
  dueAt: isoDate,
});
export const adminBusinessBoard = z.object({
  days: count,
  registered: count,
  verified: count,
  open: count,
  closed: count,
  waiting: count,
  suspended: count,
  sellingToday: count,
  late: z.array(lateOrder),
  best: z.array(
    z.object({
      id: objectId,
      name: z.string(),
      category: z.enum(CATEGORY_KEYS),
      orders: count,
      delivered: count,
      sales: money,
    }),
  ),
  /** Shops that turned away or cancelled the largest share, with enough orders to say so. */
  cancels: z.array(z.object({ id: objectId, name: z.string(), orders: count, cancelled: count })),
  least: count,
  complaints: z.array(z.object({ id: objectId, name: z.string(), complaints: count, orders: count })),
});
export const adminRiderBoard = z.object({
  days: count,
  registered: count,
  verified: count,
  online: count,
  available: count,
  delivering: count,
  offline: count,
  deliveredToday: count,
  failedToday: count,
  failed: count,
  earnedToday: signed,
  earned: signed,
  owed: signed,
  payouts: z.object({ count, amount: money }),
  late: z.array(lateOrder.extend({ rider: z.string() })),
  riders: z.array(
    z.object({
      id: objectId,
      name: z.string(),
      status: z.enum(RIDER_STATUSES),
      delivered: count,
      failed: count,
      late: count,
      /** The middle one, from accepting the trip to the end of it. */
      minutes: z.number().nullable(),
      earned: signed,
      rating: z.number().nullable(),
    }),
  ),
});
export const adminCustomerBoard = z.object({
  days: count,
  total: count,
  joinedToday: count,
  joined: count,
  /** Used the app in the last half hour. */
  activeNow: count,
  orderingToday: count,
  ordering: count,
  /** Two orders or more. */
  repeat: count,
  orders: count,
  cancelled: count,
  complaints: count,
  refundsWaiting: count,
  /** Ordered in the period before, and how many of those ordered again in this one. */
  before: count,
  kept: count,
  byDay: z.array(z.object({ day: z.string(), joined: count, ordering: count })),
});
const sales = { orders: count, delivered: count, gmv: money };
export const adminSalesBoard = z.object({
  days: count,
  byDay: z.array(z.object({ day: z.string(), ...sales })),
  byCategory: z.array(z.object({ category: z.enum(CATEGORY_KEYS), ...sales })),
  byPayment: z.array(z.object({ method: z.enum(PAYMENT_METHODS), ...sales })),
  places: z.array(
    z.object({
      /** Null for orders the customer collected. */
      estate: z.string().nullable(),
      ...sales,
      failed: count,
      minutes: z.number().nullable(),
      customers: count,
      at: place.nullable(),
    }),
  ),
});
export const boardQuery = z.object({
  days: z.coerce
    .number()
    .refine((n) => [7, 30, 90].includes(n))
    .default(30),
});

export const adminSecurity = z.object({
  days: count,
  signIns: z.object({ sent: count, verified: count, wrong: count, refused: count }),
  reasons: z.array(z.object({ reason: z.string(), count })),
  denied: z.array(
    z.object({ at: isoDate, actor: z.string(), action: z.string(), target: z.string(), outcome: z.string() }),
  ),
  newPlaces: z.array(z.object({ at: isoDate, actor: z.string() })),
  staff: z.array(
    z.object({
      id: objectId,
      name: z.string(),
      email: z.string(),
      role: z.string(),
      active: z.boolean(),
      sessions: count,
      lockedUntil: isoDate.nullable(),
      wrongTries: count,
      /** Made, but never signed in. */
      settingUp: z.boolean(),
    }),
  ),
  /** False only on a developer's own computer. */
  code: z.boolean(),
});
