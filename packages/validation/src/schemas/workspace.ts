import { z } from 'zod';
import {
  CATEGORY_KEYS,
  DELIVERY_MODES,
  ESTATES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RIDER_STATUSES,
  STOCK_REASONS,
  VEHICLES,
} from '@kiosk/shared-types';
import { FAIL_REASON_KEYS, PROMOTION_TYPES, STAFF_PERMISSIONS, STAFF_ROLES } from '@kiosk/shared-types';
import { isoDate, money, objectId, phoneInput, timeOfDay } from './common';
import { fileKey } from './money';
import { coordinates, orderAddress, orderEvent, orderItem } from './orders';

export const businessResponse = z.object({
  id: objectId,
  name: z.string(),
  category: z.enum(CATEGORY_KEYS),
  estate: z.enum(ESTATES),
  landmark: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  open: z.boolean(),
  status: z.string(),
  phone: z.string().nullable(),
  till: z.string(),
  minOrder: money,
  deliveryModes: z.array(z.enum(DELIVERY_MODES)),
  cover: z.string().nullable(),
  staffRole: z.enum(STAFF_ROLES),
  permissions: z.array(z.enum(STAFF_PERMISSIONS)),
});
export const updateBusinessBody = z
  .strictObject({
    phone: phoneInput.optional(),
    landmark: z.string().trim().min(3).max(160).optional(),
    opensAt: timeOfDay.optional(),
    closesAt: timeOfDay.optional(),
    minOrder: money.max(100_000).optional(),
    deliveryModes: z.array(z.enum(DELIVERY_MODES)).min(1).max(DELIVERY_MODES.length).optional(),
    cover: fileKey.optional(),
  })
  .refine((b) => !b.opensAt || b.opensAt !== b.closesAt, {
    path: ['closesAt'],
    message: 'Choose different times',
  });
export const businessHome = z.object({
  ordersToday: z.number().int(),
  /** Null for staff who can't see sales. */
  salesToday: money.nullable(),
  waiting: z.number().int(),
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
});

const reason = z.string().trim().min(3, 'Give a reason; the customer sees it').max(300);
export const businessOrderStatusBody = z.discriminatedUnion('status', [
  z.strictObject({ status: z.literal('accepted') }),
  z.strictObject({ status: z.literal('rejected'), reason }),
  z.strictObject({ status: z.literal('preparing') }),
  z.strictObject({ status: z.literal('ready'), deliveryMode: z.enum(DELIVERY_MODES) }),
  z.strictObject({ status: z.literal('cancelled'), reason }),
  z.strictObject({ status: z.literal('on_the_way') }),
  z.strictObject({ status: z.literal('delivered') }),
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
});
export const adjustStockResponse = z.object({ productId: objectId, stock: z.number().int() });
export const stockHistoryResponse = z.object({
  moves: z.array(
    z.object({
      id: objectId,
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

const option = z.strictObject({ label: z.string().trim().min(1).max(60), price: money.max(1_000_000) });
export const businessProduct = z.object({
  id: objectId,
  name: z.string(),
  description: z.string(),
  section: z.string(),
  price: money,
  wasPrice: money.nullable(),
  variants: z.array(option.strip()),
  addons: z.array(option.strip()),
  stock: z.number().int(),
  lowStockAt: z.number().int(),
  available: z.boolean(),
  images: z.array(z.string()),
  prescription: z.boolean(),
  ageRestricted: z.boolean(),
});
export type BusinessProduct = z.infer<typeof businessProduct>;
export const businessProductsResponse = z.object({ products: z.array(businessProduct) });
const unique = (list: { label: string }[]) => new Set(list.map((o) => o.label)).size === list.length;
export const productBody = z
  .strictObject({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(500).default(''),
    section: z.string().trim().min(2).max(40),
    price: money.min(1).max(1_000_000),
    wasPrice: money.max(1_000_000).nullable().default(null),
    variants: z.array(option).max(12).refine(unique, 'Give each size its own name').default([]),
    addons: z.array(option).max(20).refine(unique, 'Give each extra its own name').default([]),
    lowStockAt: z.number().int().min(0).max(100_000).default(5),
    image: fileKey.nullable().default(null),
    prescription: z.boolean().default(false),
    ageRestricted: z.boolean().default(false),
    /** Only when adding. Later changes go through inventory, with a reason. */
    stock: z.number().int().min(0).max(100_000).optional(),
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

export const riderResponse = z.object({
  id: objectId,
  vehicle: z.enum(VEHICLES),
  plate: z.string().nullable(),
  estate: z.enum(ESTATES),
  status: z.enum(RIDER_STATUSES),
  suspended: z.boolean(),
  rating: z.number().nullable(),
  onTimePct: z.number().int().nullable(),
  documents: z.array(z.object({ type: z.string(), verified: z.boolean() })),
  earnedToday: money,
  cashInHand: money,
  busy: z.array(z.string()),
});
export const riderStatusBody = z.strictObject({
  status: z.enum(['online', 'offline']),
  location: coordinates.optional(),
});
/** `simulated` marks positions from the delivery simulator. Production refuses it. */
export const riderLocationBody = coordinates.extend({ simulated: z.literal(true).optional() });

const spot = z.object({ lng: z.number(), lat: z.number() });
export const riderJob = z.object({
  id: objectId,
  status: z.enum(['offered', 'accepted', 'picked_up', 'completed', 'cancelled']),
  earnings: money,
  earningLines: z.array(z.object({ label: z.string(), amount: money })),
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
      instructions: z.string().nullable(),
      customer: z.string(),
      phone: z.string().nullable(),
      items: z.number().int(),
      collectCash: money,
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
export const pinBody = z.strictObject({ pin: z.string().regex(/^\d{4}$/, 'Enter the 4-digit PIN') });
export const photoBody = z.strictObject({ key: fileKey });
export const failBody = z.strictObject({
  reason: z.enum(FAIL_REASON_KEYS),
  note: z.string().trim().max(300).optional(),
});
