import { z } from 'zod';
import { availability, HOUR_CHANGES, shopHoursResponse } from './hours';
import {
  ACTORS,
  DISPUTE_CATEGORY_KEYS,
  DISPUTE_DECISION_KEYS,
  ORDER_EVENT_KEYS,
  ADMIN_SECTIONS,
  BUSINESS_STATUSES,
  DELIVERY_MODES,
  DOCUMENT_TYPES,
  FAULT_KINDS,
  INCIDENT_LEVELS,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  PRIORITIES,
  PROMOTION_TYPES,
  RIDER_STATUSES,
  ROLES,
  TICKET_TOPICS,
  VEHICLES,
  CATEGORY_ICONS,
  RESTRICTED_EVENTS,
  RECIPIENT_NOTICES,
  RISK_KIND_KEYS,
} from '@kiosk/shared-types';
import { AD_PLACEMENTS, CONFIG_KEYS, PLANS, percent } from '../config';
import { categoryInfo, withShortages } from './orders';
import { licenceRow } from './workspace';
import { categoryKey, isoDate, money, objectId, estate } from './common';
import { tracking } from './live';
import { payoutView } from './money';

/** Requests and responses for the staff console. */

export const pageQuery = z.strictObject({
  q: z.string().trim().max(80).default(''),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  view: z.string().max(30).default('all'),
});
export const paged = <T extends z.ZodType>(row: T) =>
  z.object({
    rows: z.array(row),
    total: z.number().int(),
    page: z.number().int(),
    pageSize: z.number().int(),
  });
export const reason = z.string().trim().min(3, 'Say why').max(300);
const signed = z.number().int();
/** Made once by the form, so a double click can't record something twice. */
const requestKey = z.uuid();

export const adminHealth = z.object({
  version: z.string().nullable(),
  incidents: z.array(
    z.object({
      id: objectId,
      level: z.enum(INCIDENT_LEVELS),
      title: z.string(),
      detail: z.string(),
      section: z.enum(ADMIN_SECTIONS),
      openedAt: isoDate,
      closedAt: isoDate.nullable(),
    }),
  ),
  work: z.array(z.object({ name: z.string(), lastRun: isoDate.nullable(), late: z.boolean() })),
  faults: z.array(
    z.object({
      kind: z.enum(FAULT_KINDS),
      message: z.string(),
      count: z.number().int(),
      lastAt: isoDate,
      requestId: z.string().nullable(),
      version: z.string().nullable(),
    }),
  ),
  /** What phones reported in the last 7 days, by version. */
  apps: z.array(
    z.object({
      app: z.enum(ROLES).nullable(),
      platform: z.enum(['android', 'ios']),
      version: z.string(),
      starts: z.number().int(),
      /** Out of 100. Null until there is something to count. */
      withoutCrash: z.number().nullable(),
      startedIn3s: z.number().nullable(),
      failedRequests: z.number().nullable(),
    }),
  ),
  /** Whether the settings are filled in. Not whether the service works, and never what they are. */
  services: z.array(z.object({ name: z.string(), set: z.boolean(), without: z.string() })),
  /** One line for each part of KIOSK, from what was measured or counted. */
  board: z.array(
    z.object({
      name: z.string(),
      state: z.enum(['ok', 'warning', 'down', 'off']),
      detail: z.string(),
    }),
  ),
  /** Whether anyone is told when something breaks. */
  alerts: z.object({ webhook: z.boolean(), phones: z.number().int(), heartbeat: z.boolean() }),
});
export type AdminHealth = z.infer<typeof adminHealth>;

export const adminOrderRow = z.object({
  id: objectId,
  number: z.string(),
  placedAt: isoDate,
  customer: z.string(),
  estate: z.string(),
  business: z.string(),
  rider: z.string(),
  total: money,
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  status: z.enum(ORDER_STATUSES),
  flags: z.array(z.string()),
  /** Placed for somebody else, and whether as a gift. */
  forOther: z.boolean(),
  gift: z.boolean(),
});
export const adminOrders = paged(adminOrderRow);
const economics = z.object({
  fee: money,
  riderPay: money,
  processing: money,
  operating: money,
  margin: signed,
  shortfall: money,
});
export const adminOrder = adminOrderRow.extend({
  /** Part of the number. The rest is behind `/v1/admin/reveal`. */
  customerPhone: z.string().nullable(),
  customerId: objectId,
  businessId: objectId,
  riderId: objectId.nullable(),
  /** Riders who said no to the trip it is on. */
  declinedBy: z.number().int(),
  /** The neighbourhood only. */
  address: z.string().nullable(),
  surge: money,
  code: z.string().nullable(),
  refunds: z.array(
    z.object({ id: objectId, amount: money, reason: z.string(), status: z.string(), at: isoDate }),
  ),
  tickets: z.array(
    z.object({
      id: objectId,
      kind: z.enum(['support', 'dispute', 'safety', 'appeal']),
      message: z.string(),
      status: z.string(),
      at: isoDate,
    }),
  ),
  cases: z.array(z.object({ id: objectId, number: z.string(), title: z.string(), status: z.string() })),
  items: z.array(
    z.object({ name: z.string(), qty: z.number().int(), unitPrice: money, madeToOrder: z.boolean() }),
  ),
  ...withShortages,
  /** The youngest age it may be handed to. */
  idAge: z.number().int().nullable(),
  subtotal: money,
  deliveryFee: money,
  serviceFee: money,
  discount: money,
  credit: money,
  commissionPct: z.number(),
  commission: money,
  distanceKm: z.number().nullable(),
  /** Expected when the order was accepted. Null when the business delivers or the customer collects. */
  economics: economics.extend({ minimumMargin: money }).nullable(),
  /** `used` is null until the trip ends. */
  subsidy: z.object({ reserved: money, used: money.nullable() }).nullable(),
  deliveryMode: z.enum(DELIVERY_MODES).nullable(),
  closeReason: z.string().nullable(),
  failReason: z.string().nullable(),
  history: z.array(z.object({ status: z.enum(ORDER_STATUSES), at: isoDate })),
  /** Every step, payment and PIN try, with who did it. */
  record: z.array(
    z.object({
      kind: z.enum(ORDER_EVENT_KEYS),
      value: z.string().nullable(),
      byKind: z.enum(ACTORS),
      by: z.string(),
      metres: z.number().int().nullable(),
      at: isoDate,
    }),
  ),
  /** When it should have arrived, and how long the rider needs from here. Null once it is over. */
  eta: z.object({ dueAt: isoDate, late: z.boolean(), minutes: z.number().int().nullable() }).nullable(),
  payments: z.array(
    z.object({
      id: objectId,
      receipt: z.string().nullable(),
      amount: money,
      status: z.string(),
      at: isoDate,
    }),
  ),
  proofPhoto: z.boolean(),
  canCancel: z.boolean(),
  /** A rider has accepted it and not collected it yet. */
  canUnassign: z.boolean(),
  /** How the server knows it arrived. */
  provedBy: z.enum(['pin', 'photo']).nullable(),
  /** Partly hidden. The rest is behind `/v1/admin/reveal`. */
  recipient: z
    .object({
      name: z.string(),
      phone: z.string(),
      gift: z.boolean(),
      showSender: z.boolean(),
      hasMessage: z.boolean(),
      canCorrect: z.boolean(),
      notices: z.array(z.object({ kind: z.enum(RECIPIENT_NOTICES), sent: z.boolean(), at: isoDate })),
      changes: z.array(
        z.object({
          at: isoDate,
          by: z.string(),
          verified: z.enum(['session', 'code', 'staff']),
          changed: z.string(),
          reason: z.string().nullable(),
        }),
      ),
      risks: z.array(z.object({ kind: z.enum(RISK_KIND_KEYS), at: isoDate, reviewed: z.boolean() })),
    })
    .nullable(),
});
export const adminLiveDelivery = z.object({
  jobId: objectId,
  riderId: objectId,
  order: z.string(),
  rider: z.string(),
  route: z.string(),
  /** An hour after it was ordered, or after the time the customer chose. */
  dueAt: isoDate,
  tracking,
});
export const adminLive = z.object({
  deliveries: z.array(adminLiveDelivery),
  /** Online with no job. */
  free: z.array(
    z.object({
      riderId: objectId,
      rider: z.string(),
      vehicle: z.string(),
      /** Null once the last position is too old to say where they are. */
      lng: z.number().nullable(),
      lat: z.number().nullable(),
      seenAt: isoDate.nullable(),
    }),
  ),
  /** Orders no rider has taken yet. */
  waiting: z.array(
    z.object({
      orderId: objectId,
      order: z.string(),
      business: z.string(),
      to: z.string(),
      lng: z.number().nullable(),
      lat: z.number().nullable(),
      since: isoDate,
    }),
  ),
  /** Today's, at the address the rider couldn't hand it over at. */
  failed: z.array(
    z.object({
      orderId: objectId,
      order: z.string(),
      why: z.string(),
      at: isoDate,
      lng: z.number(),
      lat: z.number(),
    }),
  ),
});
export type AdminLiveDelivery = z.infer<typeof adminLiveDelivery>;
export const reasonBody = z.strictObject({ reason });
export const linkResponse = z.object({ url: z.string() });

export const adminZones = z.object({
  zones: z.array(
    z.object({
      id: objectId,
      estate,
      city: z.string(),
      region: z.string(),
      ridersOnline: z.number().int(),
      ordersLastHour: z.number().int(),
      averageMinutes: z.number().int().nullable(),
      deliveryFee: money,
      active: z.boolean(),
    }),
  ),
  /** False while delivery is priced by distance, when zone fees aren't used. */
  feesUsed: z.boolean(),
  /** Trips KIOSK is turning away because they lose money and no subsidy covers them. */
  refused: z.array(z.string()),
});
export const zoneBody = z.strictObject({ active: z.boolean(), reason });

const businessRow = z.object({
  id: objectId,
  name: z.string(),
  owner: z.string(),
  category: categoryKey,
  estate,
  rating: z.number().nullable(),
  orders30: z.number().int(),
  commissionPct: z.number(),
  status: z.enum(BUSINESS_STATUSES),
});
const businessNow = z.object({ opening: availability });
export const adminBusinesses = paged(businessRow.extend(businessNow.shape)).extend({
  active: z.number().int(),
});
export const commissionRule = z.object({
  id: objectId,
  who: z.string(),
  pct: z.number(),
  kind: z.enum(['standard', 'promotional']),
  effectiveFrom: isoDate,
  effectiveTo: isoDate.nullable(),
  note: z.string().nullable(),
  by: z.string(),
  state: z.enum(['in_force', 'scheduled', 'past']),
});
const documentRow = z.object({
  type: z.enum(DOCUMENT_TYPES),
  verified: z.boolean(),
  expiresAt: isoDate.nullable(),
});
export const adminBusiness = businessRow.extend({
  /** A sign that it is open without anybody there. */
  missed: z.number().int(),
  /** The main shop, when this one is a branch. */
  branchOf: z.string().nullable(),
  landmark: z.string(),
  hours: shopHoursResponse,
  hourChanges: z.array(
    z.object({
      at: isoDate,
      kind: z.enum(HOUR_CHANGES),
      by: z.string(),
      before: z.string(),
      after: z.string(),
    }),
  ),
  phone: z.string().nullable(),
  ownerPhone: z.string(),
  till: z.string(),
  kraPin: z.string(),
  documents: z.array(documentRow),
  rules: z.array(commissionRule),
  /** Null for roles that can't open Finance. */
  owed: signed.nullable(),
  payoutHold: z.boolean(),
  plan: z.enum(PLANS),
});
export const businessStatusBody = z.strictObject({ status: z.enum(['active', 'suspended']), reason });
export const timezoneBody = z.strictObject({
  timezone: z
    .string()
    .max(60)
    .refine((zone) => {
      try {
        // Refuses a zone it doesn't know.
        new Intl.DateTimeFormat('en', { timeZone: zone });
        return zone.includes('/');
      } catch {
        return false;
      }
    }, 'Use a time zone such as Africa/Nairobi'),
  reason,
});
export const tillBody = z.strictObject({
  tillKind: z.enum(['till', 'paybill']),
  till: z.string().regex(/^\d{5,7}$/, 'A Till or Paybill has 5 to 7 digits'),
  reason,
});
export const documentLinkBody = z.strictObject({ type: z.enum(DOCUMENT_TYPES) });
export const documentExpiryBody = z.strictObject({ type: z.enum(DOCUMENT_TYPES), expiresOn: z.iso.date() });

const riderRow = z.object({
  id: objectId,
  name: z.string(),
  phone: z.string(),
  vehicle: z.enum(VEHICLES),
  plate: z.string().nullable(),
  estate,
  status: z.enum(RIDER_STATUSES),
  suspended: z.boolean(),
  rating: z.number().nullable(),
  earnedToday: money,
  cashInHand: money,
  documents: z.enum(['verified', 'waiting', 'missing', 'due', 'expired']),
});
export const adminRiders = paged(riderRow).extend({
  verified: z.number().int(),
  online: z.number().int(),
  applications: z.number().int(),
});
export const adminRider = riderRow.extend({
  documentList: z.array(documentRow),
  owed: signed.nullable(),
  payoutHold: z.boolean(),
  drops: z.number().int(),
  onTimePct: z.number().nullable(),
  recent: z.array(
    z.object({ id: objectId, at: isoDate, drops: z.number().int(), earnings: money, status: z.string() }),
  ),
});
export const suspendBody = z.strictObject({ suspended: z.boolean(), reason });
export const cashReceivedBody = z.strictObject({
  key: requestKey,
  amount: money.min(1).max(1_000_000),
  note: z.string().trim().max(200).default(''),
});

const customerRow = z.object({
  id: objectId,
  name: z.string(),
  phone: z.string(),
  estate: z.string(),
  orders: z.number().int(),
  spent: money,
  joinedAt: isoDate,
  flag: z.string().nullable(),
  /** The last time staff called or wrote to them. */
  contacted: z.object({ at: isoDate, outcome: z.string() }).nullable(),
});
export const adminCustomers = paged(customerRow);
export const creditBody = z.strictObject({ key: requestKey, amount: money.min(1).max(20_000), reason });

export const adminCategories = z.object({
  categories: z.array(
    z.object({
      ...categoryInfo.shape,
      businesses: z.number().int(),
      shown: z.boolean(),
      /** Off everywhere: nobody can choose it, and shops that have it keep it. */
      active: z.boolean(),
    }),
  ),
  /** Whether this person may add and change them, and say which are restricted. */
  mayRestrict: z.boolean(),
});
const categoryFields = {
  label: z.string().trim().min(2).max(60),
  icon: z.enum(CATEGORY_ICONS),
  parent: categoryKey.nullable().default(null),
  restricted: z.boolean().default(false),
};
export const newCategoryBody = z.strictObject(categoryFields);
export const categoryBody = z.strictObject({
  label: categoryFields.label.optional(),
  icon: categoryFields.icon.optional(),
  parent: categoryKey.nullable().optional(),
  restricted: z.boolean().optional(),
  active: z.boolean().optional(),
  reason,
});
export const categoriesBody = z.strictObject({
  order: z.array(categoryKey).max(200),
  hidden: z.array(categoryKey).max(200),
});

const productRow = z.object({
  id: objectId,
  name: z.string(),
  photo: z.boolean(),
  business: z.string(),
  price: money,
  reason: z.string(),
  reports: z.number().int(),
  prescription: z.boolean(),
  ageRestricted: z.boolean(),
  blocked: z.boolean(),
});
export const adminProducts = paged(productRow);
export const productActionBody = z.strictObject({
  action: z.enum(['hide', 'show', 'prescription', 'age', 'age_clear', 'dismiss', 'photo']),
  reason,
});

const promotionRow = z.object({
  id: objectId,
  code: z.string().nullable(),
  name: z.string(),
  who: z.string(),
  redemptions: z.number().int(),
  spent: money,
  budget: money.nullable(),
  startsAt: isoDate,
  endsAt: isoDate,
  state: z.enum(['running', 'nearly_spent', 'spent', 'scheduled', 'ended', 'paused']),
});
export const adminPromotions = z.object({
  promotions: z.array(promotionRow),
  campaigns: z.array(
    z.object({
      id: objectId,
      business: z.string(),
      placement: z.enum(AD_PLACEMENTS),
      title: z.string(),
      startsAt: isoDate,
      endsAt: isoDate,
      budget: money,
      status: z.string(),
      impressions: z.number().int(),
      clicks: z.number().int(),
    }),
  ),
  referrals: z.object({
    waiting: z.number().int(),
    rewarded: z.number().int(),
    spent: money,
    held: z.array(
      z.object({ id: objectId, referrer: z.string(), friend: z.string(), reason: z.string(), at: isoDate }),
    ),
  }),
});
/** The list, and whether the new one waits for a second person. */
export const promotionStarted = adminPromotions.extend({
  waiting: z.string().optional(),
  detail: z.string().optional(),
});
export const newPromotionBody = z
  .strictObject({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{3,16}$/, 'Use 3 to 16 letters and numbers'),
    name: z.string().trim().min(3).max(80),
    type: z.enum(PROMOTION_TYPES).extract(['percent', 'fixed', 'free_delivery']),
    value: money.max(100_000).default(0),
    minSpend: money.max(1_000_000).default(0),
    maxDiscount: money.min(1).max(100_000).nullable().default(null),
    estates: z.array(estate).max(200).default([]),
    firstOrderOnly: z.boolean().default(false),
    perCustomer: z.number().int().min(1).max(1000).nullable().default(null),
    maxUses: z.number().int().min(1).max(10_000_000).nullable().default(null),
    budget: money.min(1).max(100_000_000),
    startsAt: isoDate,
    endsAt: isoDate,
  })
  .refine((p) => p.type === 'free_delivery' || p.value >= 1, {
    path: ['value'],
    message: 'Enter the discount',
  })
  .refine((p) => p.type !== 'percent' || p.value <= 100, { path: ['value'], message: '100% is the most' })
  .refine((p) => p.endsAt > p.startsAt, { path: ['endsAt'], message: 'End it after it starts' });
export const campaignDecisionBody = z.strictObject({
  action: z.enum(['approve', 'refuse', 'stop']),
  note: z.string().trim().max(200).optional(),
});
export const referralDecisionBody = z.strictObject({ approve: z.boolean() });

// ---- Money ----

export const reportFilters = z.strictObject({
  from: isoDate.optional(),
  to: isoDate.optional(),
  businessId: objectId.optional(),
  category: categoryKey.optional(),
  riderId: objectId.optional(),
  customerId: objectId.optional(),
  estate: estate.optional(),
  paymentMethod: z.enum(PAYMENT_METHODS).optional(),
  status: z.enum(ORDER_STATUSES).optional(),
  /** The audit log about one record only. */
  about: z
    .string()
    .regex(/^[\w@.+-]{1,254}$/)
    .optional(),
  /** The audit log of one member of staff, or with these words in it. */
  actor: z.string().trim().max(254).optional(),
  words: z.string().trim().max(80).optional(),
  outcome: z.enum(['ok', 'denied', 'failed']).optional(),
});
export type ReportFilters = z.infer<typeof reportFilters>;

/** Every figure comes from the ledger, except GMV and order counts, which come from delivered orders. */
export const profitability = z.object({
  gmv: money,
  completedOrders: z.number().int(),
  commission: signed,
  deliveryFees: signed,
  riderPayments: signed,
  /** Delivery fees less everything riders were paid, before any subsidy. */
  deliveryMargin: signed,
  /** Losses KIOSK chose to cover from its promotional budget. */
  deliverySubsidies: signed,
  serviceFees: signed,
  advertising: signed,
  subscriptions: signed,
  /** Commission + delivery margin with subsidised losses taken out + service fees + advertising + subscriptions. */
  grossRevenue: signed,
  processing: signed,
  promotions: signed,
  referrals: signed,
  loyalty: signed,
  refundLosses: signed,
  /** Gross revenue less delivery subsidies, processing, promotions, rewards and refund losses. */
  netRevenue: signed,
  expenses: z.array(z.object({ category: z.string(), amount: signed })),
  operatingExpenses: signed,
  /** Net revenue less operating expenses. An estimate: it leaves out tax and anything not recorded. */
  operatingProfit: signed,
  /** Paid back to customers, whoever carried the cost. */
  refunds: money,
});
export type Profitability = z.infer<typeof profitability>;
export const adminFinance = z.object({
  from: isoDate,
  to: isoDate,
  summary: profitability,
  previous: profitability,
  owedToBusinesses: signed,
  owedToRiders: signed,
  payoutsOnTheirWay: signed,
  refundsWaiting: signed,
  customerCredit: signed,
  cashWithRiders: signed,
  subsidy: z.object({
    on: z.boolean(),
    budget: money,
    period: z.enum(['day', 'month']),
    maxPerOrder: money,
    /** Used by finished deliveries and set aside for open ones, in the current period. */
    used: money,
  }),
  weeks: z.array(
    z.object({
      label: z.string(),
      orders: z.number().int(),
      gmv: money,
      commission: signed,
      deliveryMargin: signed,
      serviceFees: signed,
      refunds: money,
      net: signed,
    }),
  ),
  balanced: z.boolean(),
  accounts: z.array(z.object({ account: z.string(), kind: z.string(), balance: signed })),
});
export const ledgerQuery = pageQuery.omit({ view: true }).extend({
  type: z.string().max(40).default('all'),
  account: z.string().max(40).default('all'),
  orderId: objectId.optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export const adminLedger = paged(
  z.object({
    id: objectId,
    at: isoDate,
    type: z.string(),
    debit: z.string(),
    credit: z.string(),
    amount: money,
    reference: z.string(),
    actor: z.string(),
    orderId: objectId.nullable(),
    reversed: z.boolean(),
    simulated: z.boolean(),
  }),
);
export const EXPENSE_CATEGORIES = ['hosting', 'sms', 'support', 'marketing', 'salaries', 'other'] as const;
export const expenseBody = z.strictObject({
  key: requestKey,
  category: z.enum(EXPENSE_CATEGORIES),
  amount: money.min(1).max(100_000_000),
  paidOn: z.iso.date(),
  paidFrom: z.enum(['bank', 'mpesa', 'owner_funds']),
  reference: z.string().trim().min(2).max(120),
});
export const transferBody = z
  .strictObject({
    key: requestKey,
    from: z.enum(['bank', 'mpesa', 'owner_funds']),
    to: z.enum(['bank', 'mpesa', 'owner_funds']),
    amount: money.min(1).max(1_000_000_000),
    reference: z.string().trim().min(2).max(120),
  })
  .refine((t) => t.from !== t.to, { path: ['to'], message: 'Choose two different accounts' });

const payoutRow = payoutView.extend({
  payee: z.string(),
  payeeType: z.enum(['business', 'rider', 'customer']),
  preparedBy: z.string(),
  approvedBy: z.string().nullable(),
  failure: z.string().nullable(),
  attempts: z.number().int(),
  simulated: z.boolean(),
});
export const adminPayouts = paged(payoutRow).extend({
  waiting: z.object({ count: z.number().int(), amount: money }),
  attention: z.number().int(),
  holds: z.array(z.object({ payeeType: z.enum(['business', 'rider']), payeeId: objectId, name: z.string() })),
});
export const preparePayoutsBody = z.strictObject({ payeeType: z.enum(['business', 'rider']) });
export const preparedResponse = z.object({ prepared: z.number().int(), amount: money });
export const approvePayoutsBody = z.strictObject({ ids: z.array(objectId).min(1).max(50) });
export const approvePayoutsResponse = z.object({
  results: z.array(z.object({ id: objectId, status: z.string(), message: z.string().nullable() })),
});
export const resolvePayoutBody = z.discriminatedUnion('outcome', [
  z.strictObject({
    outcome: z.literal('paid'),
    receipt: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{8,14}$/, 'Enter the M-Pesa receipt'),
  }),
  z.strictObject({ outcome: z.literal('failed'), reason }),
]);
export const holdBody = z.strictObject({
  payeeType: z.enum(['business', 'rider']),
  payeeId: objectId,
  hold: z.boolean(),
  reason,
});

const count = z.object({ count: z.number().int(), amount: money });
export const adminTransactions = paged(
  z.object({
    id: objectId,
    receipt: z.string().nullable(),
    payer: z.string(),
    amount: money,
    order: z.string().nullable(),
    purpose: z.enum(['order', 'rider_cash', 'unmatched']),
    at: isoDate,
    status: z.enum(['pending', 'confirmed', 'failed', 'expired', 'unmatched', 'returned']),
    simulated: z.boolean(),
  }),
).extend({ confirmedToday: count, pending: count, unmatched: count, failedToday: count });
export const matchBody = z.strictObject({ order: z.string().trim().toUpperCase().min(3).max(20) });

export const adminRefunds = paged(
  z.object({
    id: objectId,
    customer: z.string(),
    order: z.string(),
    orderId: objectId,
    business: z.string(),
    amount: money,
    reason: z.string(),
    /** Recommended by staff for the customer. */
    byStaff: z.boolean(),
    kind: z.enum(['complaint', 'cancelled', 'overpayment', 'left_out']),
    businessView: z.enum(['agrees', 'disagrees']).nullable(),
    status: z.enum(['requested', 'approved', 'declined', 'paid']),
    borneBy: z.enum(['business', 'kiosk']).nullable(),
    at: isoDate,
  }),
).extend({ waiting: count, canDecide: z.boolean() });
export const refundDecisionBody = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('approve'),
    borneBy: z.enum(['business', 'kiosk']),
    amount: money.min(1).optional(),
    reason,
  }),
  z.strictObject({ decision: z.literal('decline'), note: reason }),
]);

// ---- Trust and support ----

export const adminTickets = paged(
  z.object({
    id: objectId,
    from: z.string(),
    phone: z.string(),
    role: z.string(),
    message: z.string(),
    kind: z.enum(['support', 'dispute', 'safety', 'appeal']),
    reference: z.string().nullable(),
    category: z.enum(DISPUTE_CATEGORY_KEYS).nullable(),
    decision: z.enum(DISPUTE_DECISION_KEYS).nullable(),
    /** KIOSK asked this person for their side of another dispute. */
    side: z.boolean(),
    order: z.string().nullable(),
    orderId: objectId.nullable(),
    owner: z.string().nullable(),
    reply: z.string().nullable(),
    status: z.enum(['open', 'resolved']),
    stage: z.enum(['open', 'pending', 'escalated']),
    priority: z.enum(PRIORITIES),
    topic: z.enum(TICKET_TOPICS).nullable(),
    outcome: z.string().nullable(),
    at: isoDate,
  }),
).extend({ open: z.number().int(), resolvedToday: z.number().int() });
export const ticketBody = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('take') }),
  z.strictObject({ action: z.literal('reply'), text: z.string().trim().min(2).max(400) }),
  z.strictObject({ action: z.literal('dispute') }),
  z.strictObject({ action: z.literal('resolve'), text: reason }),
  z.strictObject({ action: z.literal('reopen'), text: reason }),
  /** For staff only. */
  z.strictObject({ action: z.literal('note'), text: z.string().trim().min(2).max(1000) }),
  z.strictObject({ action: z.literal('assign'), to: objectId }),
  z.strictObject({
    action: z.literal('sort'),
    priority: z.enum(PRIORITIES),
    topic: z.enum(TICKET_TOPICS).nullable(),
  }),
  z.strictObject({ action: z.literal('pending') }),
  z.strictObject({ action: z.literal('escalate'), text: reason }),
]);

export const adminExpiring = z.object({
  documents: z.array(
    z.object({
      ownerId: objectId,
      kind: z.enum(['business', 'rider']),
      name: z.string(),
      type: z.enum(DOCUMENT_TYPES),
      expiresAt: isoDate,
    }),
  ),
});
export const reminderBody = z.strictObject({
  kind: z.enum(['business', 'rider']),
  ownerId: objectId,
  type: z.enum(DOCUMENT_TYPES),
});

// ---- Reports and settings ----

export const REPORTS = {
  orders: { label: 'Orders', detail: 'Every order with its amounts, payment and status.', section: 'orders' },
  orders_by_estate: {
    label: 'Orders by estate',
    detail: 'Orders, GMV and delivery times per estate, by day.',
    section: 'reports',
  },
  businesses: {
    label: 'Business performance',
    detail: 'Acceptance, preparation time, ratings and cancellations.',
    section: 'businesses',
  },
  riders: {
    label: 'Rider performance',
    detail: 'Deliveries, on-time rate, ratings and cash held.',
    section: 'riders',
  },
  revenue_daily: { label: 'Daily revenue', detail: 'Revenue and margin, by day.', section: 'finance' },
  revenue_weekly: { label: 'Weekly revenue', detail: 'Revenue and margin, by week.', section: 'finance' },
  revenue_monthly: { label: 'Monthly revenue', detail: 'Revenue and margin, by month.', section: 'finance' },
  commission: {
    label: 'KRA commission report',
    detail: 'Commission invoiced per business for tax.',
    section: 'finance',
  },
  settlements: { label: 'Settlements', detail: 'Every payout to a business or rider.', section: 'payouts' },
  rider_earnings: {
    label: 'Rider earnings',
    detail: 'Pay, bonuses and payouts per rider.',
    section: 'payouts',
  },
  mpesa: {
    label: 'M-Pesa statement',
    detail: 'Every Daraja receipt with its order, for reconciliation.',
    section: 'transactions',
  },
  refunds: { label: 'Refunds', detail: 'Reasons, amounts and who paid for each.', section: 'refunds' },
  promotions: {
    label: 'Promotion spend',
    detail: 'What each code cost and who used it.',
    section: 'promotions',
  },
  referrals: { label: 'Referral spend', detail: 'Rewards paid for each invitation.', section: 'promotions' },
  expenses: { label: 'Operating costs', detail: 'Recorded expenses and M-Pesa charges.', section: 'finance' },
  ledger: { label: 'Ledger for accounts', detail: 'Every double entry in the period.', section: 'finance' },
  never_ordered: {
    label: 'Joined, never ordered',
    detail: 'Customers without an order, how long ago they joined, and when staff last contacted them.',
    section: 'customers',
  },
  audit: { label: 'Audit log', detail: 'Every staff action and refusal.', section: 'audit' },
  administrators: {
    label: 'Administrators',
    detail: 'Everyone on the administration team, with their role, status and last sign-in.',
    section: 'admins',
  },
  admin_sign_ins: {
    label: 'Administrator sign-ins',
    detail: 'Every sign-in and refused try, with its address and browser.',
    section: 'admins',
  },
} as const satisfies Record<
  string,
  { label: string; detail: string; section: (typeof ADMIN_SECTIONS)[number] }
>;
export type ReportKey = keyof typeof REPORTS;
export const REPORT_KEYS = Object.keys(REPORTS) as [ReportKey, ...ReportKey[]];
export const reportQuery = reportFilters.extend({ format: z.enum(['csv', 'xlsx']).default('csv') });
export const reportFile = z.object({ filename: z.string(), contentType: z.string(), base64: z.string() });

export const adminSettings = z.object({
  /** The request a second person has to approve, when the change needed one. */
  waiting: objectId.optional(),
  drafts: z.array(
    z.object({
      id: objectId,
      key: z.enum(CONFIG_KEYS),
      value: z.unknown(),
      effectiveFrom: isoDate.nullable(),
      reason: z.string(),
      by: z.string(),
      at: isoDate,
    }),
  ),
  configs: z.array(
    z.object({
      key: z.enum(CONFIG_KEYS),
      label: z.string(),
      value: z.unknown(),
      history: z.array(
        z.object({
          id: objectId,
          value: z.unknown(),
          effectiveFrom: isoDate,
          by: z.string(),
          note: z.string().nullable(),
          state: z.enum(['in_force', 'scheduled', 'past']),
        }),
      ),
    }),
  ),
  commission: z.object({
    byCategory: z.array(z.object({ category: categoryKey, pct: z.number() })),
    rules: z.array(commissionRule),
  }),
  /** What one delivery earns at each distance with the prices in force. */
  margins: z.object({
    zones: z.array(z.object({ estate, fee: money })),
    rows: z.array(economics.extend({ label: z.string(), km: z.number() })),
    /** Rows that lose money with no budget to cover them, so orders there are refused. */
    refused: z.array(z.string()),
    subsidy: z.object({
      on: z.boolean(),
      budget: money,
      period: z.enum(['day', 'month']),
      maxPerOrder: money,
      used: money,
    }),
  }),
});
export const configBody = z.strictObject({
  value: z.record(z.string(), z.unknown()),
  /** Left out, the change starts now. */
  effectiveFrom: isoDate.optional(),
  note: reason,
  /** Needed when the change leaves some deliveries earning less than they cost. */
  acceptLoss: z.boolean().optional(),
});
export const commissionBody = z.strictObject({
  category: categoryKey.optional(),
  businessId: objectId.optional(),
  pct: percent,
  kind: z.enum(['standard', 'promotional']),
  effectiveFrom: isoDate.optional(),
  effectiveTo: isoDate.optional(),
  note: reason,
});
export const planForBody = z.strictObject({ plan: z.enum(PLANS), price: money.optional(), reason });

export const passwordBody = z.strictObject({
  current: z.string().min(1).max(200),
  next: z.string().min(12, 'Use at least 12 characters').max(200),
});
export const ticketResponse = z.object({ url: z.string(), ticket: z.string() });

export const lookupQuery = z.strictObject({
  kind: z.enum(['business', 'rider', 'customer']),
  q: z.string().trim().max(80).default(''),
});
export const lookupResponse = z.object({ options: z.array(z.object({ id: objectId, label: z.string() })) });
export const reportProductBody = z.strictObject({
  reason: z.enum(['wrong_price', 'wrong_photo', 'not_allowed', 'other']),
});
export const categoriesResponse = z.object({
  /** The kinds of shop to show, in order. */
  categories: z.array(categoryKey),
  /** Every kind and what is under it, with its name and picture. */
  list: z.array(categoryInfo),
  /** KIOSK's own offer for a first order, if one is running. */
  welcome: z.object({ code: z.string(), title: z.string() }).nullable(),
});

// ---- Goods with a minimum age ----

export const adminLicences = paged(licenceRow);
export const licenceDecision = z.discriminatedUnion('decision', [
  z.strictObject({
    decision: z.literal('approve'),
    /** As printed on it, read by the person who approves. */
    expiresOn: z.iso.date(),
    /** Who or what confirmed that it is real, such as the issuer's register. */
    checkedWith: z.string().trim().min(5, 'Say how you checked it with the issuer').max(300),
  }),
  z.strictObject({ decision: z.literal('reject'), reason }),
]);
export const withdrawLicenceBody = z.strictObject({ reason });
export const adminRestricted = z.object({
  live: z.boolean(),
  /** Why nothing can be sold, in words. Empty when it can. */
  blockers: z.array(z.string()),
  minimumAge: z.number().int(),
  licences: z.array(z.string()),
  places: z.array(z.object({ region: z.string(), hours: z.string(), except: z.array(z.string()) })),
  legal: z.object({
    source: z.string(),
    checkedBy: z.string(),
    checkedOn: z.string(),
    reviewBy: z.string(),
  }),
  figures: z.object({
    licensedShops: z.number().int(),
    waitingLicences: z.number().int(),
    expiringSoon: z.number().int(),
    stoppedShops: z.number().int(),
    openOrders: z.number().int(),
    refusedAtDoor: z.number().int(),
  }),
  orders: z.array(
    z.object({
      id: objectId,
      number: z.string(),
      business: z.string(),
      estate: z.string().nullable(),
      status: z.string(),
      idAge: z.number().int(),
      idChecked: z.boolean(),
      placedAt: isoDate,
    }),
  ),
  events: z.array(
    z.object({
      id: objectId,
      kind: z.enum(RESTRICTED_EVENTS),
      business: z.string().nullable(),
      order: z.object({ id: objectId, number: z.string() }).nullable(),
      by: z.string(),
      detail: z.string(),
      at: isoDate,
    }),
  ),
});
