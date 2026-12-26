import { z } from 'zod';
import {
  COUNTER_METHODS,
  LICENCE_STATUSES,
  DELIVERY_MODES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RIDER_STATUSES,
  STOCK_REASONS,
  VEHICLES,
} from '@kiosk/shared-types';
import { FAIL_REASON_KEYS, PROMOTION_TYPES, STAFF_PERMISSIONS, STAFF_ROLES } from '@kiosk/shared-types';
import { categoryKey, isoDate, money, objectId, phoneInput, timeOfDay, estate } from './common';
import { shopHoursResponse } from './hours';
import { fileKey } from './money';
import { coordinates, orderAddress, orderEvent, orderItem, withShortages } from './orders';

export const businessResponse = z.object({
  id: objectId,
  name: z.string(),
  category: categoryKey,
  subcategories: z.array(categoryKey),
  estate,
  landmark: z.string(),
  open: z.boolean(),
  hours: shopHoursResponse,
  /** For apps from before `hours`: the earliest and latest of the week. */
  opensAt: z.string(),
  closesAt: z.string(),
  status: z.string(),
  phone: z.string().nullable(),
  till: z.string(),
  minOrder: money,
  deliveryModes: z.array(z.enum(DELIVERY_MODES)),
  cover: z.string().nullable(),
  radiusKm: z.number().nullable(),
  areas: z.array(z.string()),
  deliveryHours: z.object({ from: z.string(), to: z.string() }).nullable(),
  returnsPolicy: z.string().nullable(),
  staffRole: z.enum(STAFF_ROLES),
  permissions: z.array(z.enum(STAFF_PERMISSIONS)),
});
export const updateBusinessBody = z
  .strictObject({
    phone: phoneInput.optional(),
    landmark: z.string().trim().min(3).max(160).optional(),
    /** From apps that know one pair of times. New ones send the week to /v1/business/hours. */
    opensAt: timeOfDay.optional(),
    closesAt: timeOfDay.optional(),
    minOrder: money.max(100_000).optional(),
    deliveryModes: z.array(z.enum(DELIVERY_MODES)).min(1).max(DELIVERY_MODES.length).optional(),
    cover: fileKey.optional(),
    subcategories: z.array(categoryKey).max(12).optional(),
    /** How far the shop delivers. Null means as far as KIOSK goes. */
    radiusKm: z.number().min(0.5).max(100).nullable().optional(),
    /** The only neighbourhoods it delivers to. Empty means any within reach. */
    areas: z.array(estate).max(200).optional(),
    /** When deliveries go out. Null means whenever the shop is open. */
    deliveryHours: z.strictObject({ from: timeOfDay, to: timeOfDay }).nullable().optional(),
    returnsPolicy: z.string().trim().max(500).nullable().optional(),
  })
  .refine((b) => !b.deliveryHours || b.deliveryHours.from !== b.deliveryHours.to, {
    path: ['deliveryHours'],
    message: 'Choose different times',
  });
export const businessHome = z.object({
  ordersToday: z.number().int(),
  /** Null for staff who can't see sales. */
  salesToday: money.nullable(),
  waiting: z.number().int(),
  /** Accepted and not yet ready. */
  preparing: z.number().int(),
  /** With a rider, on the way to the customer. */
  outNow: z.number().int(),
  lowStock: z.number().int(),
  liveOrder: z
    .object({ id: objectId, number: z.string(), rider: z.string(), plate: z.string().nullable() })
    .nullable(),
});

export const businessOrderSummary = z.object({
  id: objectId,
  number: z.string(),
  status: z.enum(ORDER_STATUSES),
  paymentMethod: z.enum(PAYMENT_METHODS),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  total: money,
  placedAt: isoDate,
  scheduledFor: isoDate.nullable(),
  customer: z.object({ name: z.string(), estate: z.string().nullable() }),
  items: z.array(orderItem),
  /** The buyer ordered this for another person. */
  forOther: z.object({ name: z.string(), gift: z.boolean() }).nullable().default(null),
});

export const businessOrder = businessOrderSummary.extend({
  customer: z.object({ name: z.string(), phone: z.string().nullable(), estate: z.string().nullable() }),
  address: orderAddress.nullable(),
  instructions: z.string().nullable(),
  subtotal: money,
  discount: money,
  deliveryFee: money,
  deliveryMode: z.enum(DELIVERY_MODES).nullable(),
  history: z.array(orderEvent),
  reason: z.string().nullable(),
  rider: z.object({ name: z.string(), phone: z.string(), plate: z.string().nullable() }).nullable(),
  /** The member of the shop's staff who is bringing it. */
  carrier: z.string().nullable(),
  /** Numbers and the address only when the shop's own staff deliver. */
  recipient: z
    .object({
      name: z.string(),
      phone: z.string().nullable(),
      altPhone: z.string().nullable(),
      gift: z.boolean(),
      /** What the buyer wrote, for the card that goes with it. */
      message: z.string().nullable(),
    })
    .nullable()
    .default(null),
  /** The youngest age it may be handed to. Whoever hands it over checks ID. */
  idAge: z.number().int().nullable(),
  ...withShortages,
});
/** `line` counts from 0, in the order the items are listed. */
export const shortageBody = z.strictObject({
  line: z.number().int().min(0).max(200),
  qty: z.number().int().min(1).max(999),
  offerId: objectId.optional(),
});
export const carriersResponse = z.object({
  staff: z.array(z.object({ id: objectId, name: z.string(), you: z.boolean() })),
});

const pin = z.string().regex(/^\d{4}$/, 'Enter the 4-digit PIN');
const reason = z.string().trim().min(3, 'Give a reason; the customer sees it').max(300);
export const businessOrderStatusBody = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('accepted') }),
  z.strictObject({ status: z.literal('rejected'), reason }),
  z.strictObject({ status: z.literal('preparing') }),
  z.strictObject({ status: z.literal('ready'), deliveryMode: z.enum(DELIVERY_MODES) }),
  z.strictObject({ status: z.literal('cancelled'), reason }),
  // Only what the shop hands over itself: its own staff couldn't deliver it, or nobody came to collect it.
  z.strictObject({ status: z.literal('failed'), failReason: z.enum(FAIL_REASON_KEYS) }),
  z.strictObject({ status: z.literal('on_the_way'), staffId: objectId.optional() }),
  // The customer's PIN, or the key of a photo when they can't give it. The server refuses one with neither.
  z.strictObject({
    status: z.literal('delivered'),
    pin: pin.optional(),
    photo: fileKey.optional(),
    idChecked: z.boolean().default(false),
  }),
]);

export const openBody = z.strictObject({ open: z.boolean() });

export const adjustStockBody = z.strictObject({
  change: z
    .number()
    .int()
    .min(-100_000)
    .max(100_000)
    .refine((n) => n !== 0, 'Enter a number other than 0'),
  reason: z.enum(STOCK_REASONS),
  /** Which size and colour, for a product that counts them apart. */
  variant: z.string().max(60).optional(),
});
export const adjustStockResponse = z.object({ productId: objectId, stock: z.number().int() });
export const stockHistoryResponse = z.object({
  moves: z.array(
    z.object({
      id: objectId,
      /** Left out once the product is gone. */
      productId: objectId.optional(),
      product: z.string(),
      change: z.number().int(),
      balance: z.number().int(),
      reason: z.string(),
      by: z.string(),
      at: isoDate,
    }),
  ),
});
export const businessOrdersResponse = z.object({ orders: z.array(businessOrderSummary) });

const option = z.strictObject({ label: z.string().trim().min(1).max(60), price: money.max(100_000_000) });
const variant = option.extend({
  size: z.string().trim().max(30).nullable().default(null),
  colour: z.string().trim().max(30).nullable().default(null),
  /** Left out when the product has one count for every size. When changing a product, only a new size's count is used. */
  stock: z.number().int().min(0).max(100_000).nullable().default(null),
});
export const businessProduct = z.object({
  id: objectId,
  name: z.string(),
  description: z.string(),
  section: z.string(),
  price: money,
  wasPrice: money.nullable(),
  variants: z.array(variant.strip()),
  addons: z.array(option.strip()),
  stock: z.number().int(),
  lowStockAt: z.number().int(),
  available: z.boolean(),
  images: z.array(z.string()),
  prescription: z.boolean(),
  ageRestricted: z.boolean(),
  /** KIOSK treats it as having a minimum age, whoever marked it. */
  restricted: z.boolean(),
  fabric: z.string().nullable(),
  measurements: z.array(z.string()),
  makeDays: z.number().int().nullable(),
  finalSale: z.boolean(),
});
export type BusinessProduct = z.infer<typeof businessProduct>;
export const businessProductsResponse = z.object({ products: z.array(businessProduct) });
const unique = (list: { label: string }[]) => new Set(list.map((o) => o.label)).size === list.length;
export const productBody = z
  .strictObject({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).default(''),
    section: z.string().trim().min(2).max(40),
    price: money.min(1).max(100_000_000),
    wasPrice: money.max(100_000_000).nullable().default(null),
    variants: z.array(variant).max(60).refine(unique, 'Give each size its own name').default([]),
    addons: z.array(option).max(20).refine(unique, 'Give each extra its own name').default([]),
    lowStockAt: z.number().int().min(0).max(100_000).default(5),
    image: fileKey.nullable().default(null),
    /** Every photo in order: new uploads, and the addresses of those already there. Wins over `image`. */
    images: z.array(z.string().max(200)).max(6).optional(),
    fabric: z.string().trim().max(60).nullable().default(null),
    measurements: z
      .array(z.string().trim().min(2).max(40))
      .max(15)
      .refine((m) => new Set(m).size === m.length, 'List each measurement once')
      .default([]),
    /** Days it takes to make after someone orders. Null for something ready to go. */
    makeDays: z.number().int().min(1).max(120).nullable().default(null),
    finalSale: z.boolean().default(false),
    prescription: z.boolean().default(false),
    ageRestricted: z.boolean().default(false),
    /** Only when adding. Later changes go through inventory, with a reason. */
    stock: z.number().int().min(0).max(100_000).optional(),
  })
  .refine((p) => new Set(p.variants.map((v) => v.stock === null)).size < 2, {
    path: ['variants'],
    message: 'Count every size, or none',
  })
  .refine((p) => p.wasPrice === null || p.wasPrice > p.price, {
    path: ['wasPrice'],
    message: 'The old price must be higher than the new one',
  });
export const availableBody = z.strictObject({ available: z.boolean() });

export const businessPromotion = z.object({
  id: objectId,
  name: z.string(),
  type: z.enum(PROMOTION_TYPES),
  value: z.number(),
  products: z.array(z.string()),
  startsAt: isoDate,
  endsAt: isoDate,
  active: z.boolean(),
  redemptions: z.number().int(),
  spent: money,
});
export const businessPromotions = z.object({ promotions: z.array(businessPromotion) });
export const promotionBody = z
  .strictObject({
    name: z.string().trim().min(3).max(60),
    type: z.enum(['percent', 'fixed', 'bogo', 'deal']),
    value: z.number().int().min(0).max(1_000_000).default(0),
    productIds: z.array(objectId).min(1, 'Choose at least one product').max(100),
    days: z.number().int().min(1).max(365),
  })
  .refine((p) => p.type === 'bogo' || p.value > 0, { path: ['value'], message: 'Enter a number above 0' })
  .refine((p) => p.type !== 'percent' || p.value <= 100, { path: ['value'], message: 'Up to 100' });
export const activeBody = z.strictObject({ active: z.boolean() });

const hired = z.enum(['manager', 'cashier', 'order_manager', 'inventory_manager']);
export const staffResponse = z.object({
  staff: z.array(
    z.object({
      id: objectId,
      name: z.string(),
      phone: z.string(),
      staffRole: z.enum(STAFF_ROLES),
      you: z.boolean(),
    }),
  ),
});
export const addStaffBody = z.strictObject({ phone: phoneInput, staffRole: hired });
export const changeStaffBody = z.strictObject({ staffRole: hired });

// ---- Branches ----

export const branchesResponse = z.object({
  branches: z.array(
    z.object({
      id: objectId,
      name: z.string(),
      estate,
      status: z.string(),
      open: z.boolean(),
      /** The one this app is showing. */
      current: z.boolean(),
      main: z.boolean(),
    }),
  ),
});
export const branchBody = z.strictObject({
  name: z.string().trim().min(2).max(80),
  estate,
  landmark: z.string().trim().min(3).max(160),
  location: coordinates.optional(),
  phone: phoneInput,
});

// ---- Sales at the counter ----

export const counterSaleBody = z
  .strictObject({
    /** Made by the app for each sale, so a retry on a weak network can't record it twice. */
    clientKey: z.uuid(),
    items: z
      .array(
        z.strictObject({
          productId: objectId,
          variant: z.string().max(60).optional(),
          qty: z.number().int().min(1).max(999),
        }),
      )
      .max(50)
      .default([]),
    /** Money for something that isn't in the product list. */
    other: money.max(100_000_000).default(0),
    method: z.enum(COUNTER_METHODS),
    /** The code in the customer's M-Pesa message. */
    reference: z.string().trim().toUpperCase().max(30).optional(),
    note: z.string().trim().max(120).optional(),
  })
  .refine((s) => s.items.length > 0 || s.other > 0, 'Add something to the sale');
const counterSale = z.object({
  id: objectId,
  at: isoDate,
  by: z.string(),
  method: z.enum(COUNTER_METHODS),
  reference: z.string().nullable(),
  note: z.string().nullable(),
  items: z.array(z.object({ name: z.string(), qty: z.number().int(), total: money })),
  total: money,
  voided: z.boolean(),
});
export const daySummary = z.object({
  day: z.string(),
  online: z.object({ orders: z.number().int(), total: money, inApp: money, cash: money }),
  counter: z.object({
    sales: z.number().int(),
    total: money,
    cash: money,
    mobileMoney: money,
    credit: money,
  }),
  total: money,
  /** Cash that should be in the drawer from today: counter sales, and deliveries by the shop's own staff. */
  cashExpected: money,
  best: z.array(z.object({ name: z.string(), qty: z.number().int(), total: money })),
  lowStock: z.array(z.object({ name: z.string(), stock: z.number().int() })),
  sales: z.array(counterSale),
});
export type DaySummary = z.infer<typeof daySummary>;
export const dayQuery = z.strictObject({
  day: z
    .string()
    .regex(/^\d{4}-\d\d-\d\d$/)
    .optional(),
});

export const riderResponse = z.object({
  id: objectId,
  vehicle: z.enum(VEHICLES),
  plate: z.string().nullable(),
  estate,
  status: z.enum(RIDER_STATUSES),
  suspended: z.boolean(),
  rating: z.number().nullable(),
  onTimePct: z.number().int().nullable(),
  documents: z.array(z.object({ type: z.string(), verified: z.boolean() })),
  earnedToday: money,
  deliveredToday: z.number().int(),
  cashInHand: money,
  busy: z.array(z.string()),
  /** Who hears if they ask for help. */
  emergency: z.object({ name: z.string(), phone: z.string() }).nullable(),
});
export const emergencyBody = z.strictObject({ name: z.string().trim().min(2).max(60), phone: phoneInput });
export const sosBody = z.strictObject({
  what: z.enum(['accident', 'threat', 'breakdown', 'medical', 'other']),
  /** Sent only if the rider's phone knows it. */
  location: coordinates.optional(),
});
export type SosBody = z.infer<typeof sosBody>;
export const sosResponse = z.object({ ok: z.literal(true), contactTold: z.boolean() });
export const riderStatusBody = z.strictObject({
  status: z.enum(['online', 'offline']),
  location: coordinates.optional(),
});
/** `mocked` is what an Android phone says about a position that another app made up. */
export const positionBody = coordinates.extend({ mocked: z.literal(true).optional() });
/** `simulated` marks positions from the delivery simulator. Production refuses it. */
export const riderLocationBody = positionBody.extend({ simulated: z.literal(true).optional() });

const spot = z.object({ lng: z.number(), lat: z.number() });
export const riderJob = z.object({
  id: objectId,
  status: z.enum(['offered', 'accepted', 'picked_up', 'completed', 'cancelled']),
  earnings: money,
  earningLines: z.array(z.object({ label: z.string(), amount: money })),
  /** When the rider reached the shop. */
  arrivedAt: isoDate.nullable().default(null),
  distanceKm: z.number(),
  minutes: z.number().int(),
  cash: money,
  pickup: z.object({
    name: z.string(),
    estate: z.string(),
    landmark: z.string(),
    /** Only once the job is theirs. */
    phone: z.string().nullable(),
    at: spot,
  }),
  drops: z.array(
    z.object({
      orderId: objectId,
      number: z.string(),
      estate: z.string(),
      landmark: z.string(),
      building: z.string(),
      street: z.string(),
      house: z.string(),
      directions: z.string(),
      instructions: z.string().nullable(),
      customer: z.string(),
      phone: z.string().nullable(),
      altPhone: z.string().nullable().default(null),
      /** `customer` is the recipient then, and nothing here is about the buyer. */
      forOther: z.boolean().default(false),
      gift: z.boolean().default(false),
      items: z.number().int(),
      collectCash: money,
      /** The youngest age it may be handed to. */
      idAge: z.number().int().nullable(),
      status: z.enum(['waiting', 'delivered', 'failed', 'cancelled']),
      failReason: z.string().nullable(),
      at: spot,
    }),
  ),
  startedAt: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
});
export type RiderJob = z.infer<typeof riderJob>;
export const riderJobsResponse = z.object({ active: riderJob.nullable(), offers: z.array(riderJob) });
export const riderHistoryResponse = z.object({ jobs: z.array(riderJob) });
/** Whoever hands over goods with a minimum age says that they looked at ID. */
const idChecked = z.boolean().default(false);
export const pinBody = z.strictObject({ pin, idChecked });
export const photoBody = z.strictObject({ key: fileKey, idChecked });
export const failBody = z.strictObject({
  reason: z.enum(FAIL_REASON_KEYS),
  note: z.string().trim().max(300).optional(),
});

// ---- Licences for goods with a minimum age ----

const licence = {
  id: objectId,
  kind: z.string(),
  number: z.string(),
  issuer: z.string(),
  status: z.enum(LICENCE_STATUSES),
  expiresOn: z.string(),
  note: z.string().nullable(),
  sentAt: isoDate,
};
export const businessLicences = z.object({
  /** Whether KIOSK sells these goods in this country today. */
  open: z.boolean(),
  /** Whether this shop may sell them now. */
  selling: z.boolean(),
  /** Whether what this shop is for needs a licence. */
  needed: z.boolean(),
  minimumAge: z.number().int(),
  terms: z.string(),
  version: z.string(),
  required: z.array(z.string()),
  licences: z.array(z.object(licence)),
  /** Things on this shop's list that customers can't see until it may sell them. */
  hiddenProducts: z.number().int(),
});
export type BusinessLicences = z.infer<typeof businessLicences>;
export const licenceBody = z.strictObject({
  kind: z.string().trim().min(3).max(80),
  number: z.string().trim().min(3).max(60),
  issuer: z.string().trim().min(3).max(120),
  expiresOn: z.iso.date(),
  file: fileKey,
  /** The terms they agreed to. */
  acceptTerms: z.string().max(40),
});
export const licenceRow = z.object({
  ...licence,
  businessId: objectId,
  business: z.string(),
  decidedBy: z.string().nullable(),
  decidedAt: isoDate.nullable(),
});
