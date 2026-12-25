import {
  ADMIN_SECTIONS,
  BLOCK_KEYS,
  CATEGORY_KEYS,
  CHART_KEYS,
  DASHBOARDS,
  INCIDENT_LEVELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  RIDER_STATUSES,
  SUBJECTS,
  WIDGET_KEYS,
} from '@kiosk/shared-types';
import { z } from 'zod';
import { isoDate, money, objectId } from './common';
import { paged, reason } from './console';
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

// ---- The dashboard of one person ----

export const dashboardQuery = z.strictObject({
  /** 1 is today. Left out, it is the period this dashboard opens with. */
  days: z.coerce
    .number()
    .pipe(z.union([1, 7, 30, 90].map((n) => z.literal(n))))
    .optional(),
});
export const adminDashboard = z.object({
  at: isoDate,
  days: z.number().int(),
  dashboard: z.enum(DASHBOARDS),
  title: z.string(),
  note: z.string(),
  /** Only figures this person may see, in the order they chose. The others aren't counted at all. */
  groups: z.array(
    z.object({
      title: z.string(),
      widgets: z.array(
        z.object({
          key: z.enum(WIDGET_KEYS),
          label: z.string(),
          note: z.string(),
          kind: z.enum(['count', 'money', 'percent', 'change', 'minutes', 'text']),
          /** Null when there is nothing to work it out from yet. */
          value: z.union([z.number(), z.string()]).nullable(),
          /** The records behind it, when this person may open them. */
          path: z.string().nullable(),
          period: z.boolean(),
          alert: z.boolean(),
        }),
      ),
    }),
  ),
  hidden: z.array(z.object({ key: z.enum(WIDGET_KEYS), label: z.string() })),
  charts: z.array(
    z.object({
      key: z.enum(CHART_KEYS),
      label: z.string(),
      names: z.array(z.string()),
      money: z.boolean(),
      points: z.array(z.object({ day: z.string(), values: z.array(z.number()) })),
    }),
  ),
  blocks: z.array(z.enum(BLOCK_KEYS)),
  /** Tickets and cases that are this person's to finish. */
  tasks: z.array(
    z.object({ kind: z.enum(['support', 'disputes', 'case']), id: objectId, title: z.string(), at: isoDate }),
  ),
  /** What others asked for that this person could decide. */
  approvals: z.array(z.object({ id: objectId, title: z.string(), by: z.string(), at: isoDate })),
  /** Everyone's for those who may read the audit log, and one's own for the rest. */
  activity: z.object({
    everyone: z.boolean(),
    rows: z.array(z.object({ at: isoDate, by: z.string(), action: z.string(), target: z.string() })),
  }),
});
export type AdminDashboard = z.infer<typeof adminDashboard>;
export const layoutBody = z.strictObject({
  order: z.array(z.enum(WIDGET_KEYS)).max(WIDGET_KEYS.length),
  hidden: z.array(z.enum(WIDGET_KEYS)).max(WIDGET_KEYS.length),
});

/** Jobs no rider has taken, and who could. */
export const adminDispatch = z.object({
  jobs: z.array(
    z.object({
      id: objectId,
      business: z.string(),
      from: z.string(),
      to: z.array(z.string()),
      orders: z.array(z.object({ id: objectId, number: z.string() })),
      since: isoDate,
      distanceKm: z.number(),
      pays: money,
      cash: money,
      declinedBy: count,
      /** Free riders, nearest first. The distance is from a position of the last ten minutes, or their estate. */
      riders: z.array(
        z.object({
          id: objectId,
          name: z.string(),
          vehicle: z.string(),
          km: z.number(),
          fresh: z.boolean(),
          /** Why this rider can't take it, or null. */
          cannot: z.string().nullable(),
        }),
      ),
    }),
  ),
  free: count,
});
export const assignBody = z.strictObject({ riderId: objectId, reason });

/** What support asks for on a customer's behalf. Someone with the permission for refunds decides. */
export const recommendRefundBody = z.strictObject({ amount: money.min(1), reason });

/** What staff said to people, and how, newest first. */
export const adminCommunications = paged(
  z.object({
    at: isoDate,
    by: z.string(),
    how: z.string(),
    /** Whom: a masked name for a customer, since the record behind it has the rest. */
    who: z.string(),
    kind: z.enum(['customer', 'business', 'rider']),
    text: z.string(),
    path: z.string().nullable(),
  }),
);

/** How many customers are in each group. Never who. */
export const adminSegments = z.object({
  segments: z.array(
    z.object({ key: z.string(), label: z.string(), note: z.string(), people: count, agreed: count }),
  ),
  estates: z.array(z.object({ estate: z.string(), people: count })),
});

/** Cash that riders collected and KIOSK hasn't got yet. */
export const adminCash = z.object({
  held: signed,
  /** The same from the ledger. The two must agree. */
  books: signed,
  collected: money,
  handedIn: money,
  riders: z.array(
    z.object({
      id: objectId,
      name: z.string(),
      cash: money,
      lastHandedIn: isoDate.nullable(),
      overLimit: z.boolean(),
    }),
  ),
  recent: z.array(
    z.object({ at: isoDate, rider: z.string(), amount: money, by: z.string(), note: z.string() }),
  ),
});

/** Businesses with something nobody has settled. */
export const adminBusinessIssues = paged(
  z.object({
    id: objectId,
    name: z.string(),
    status: z.string(),
    tickets: count,
    disputes: count,
    cases: count,
    since: isoDate,
  }),
);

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
