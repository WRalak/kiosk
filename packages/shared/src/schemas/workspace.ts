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
} from '../constants';
import { isoDate, money, objectId } from './common';
import { orderAddress, orderEvent, orderItem } from './orders';

export const businessResponse = z.object({
  id: objectId,
  name: z.string(),
  category: z.enum(CATEGORY_KEYS),
  estate: z.enum(ESTATES),
  landmark: z.string(),
  opensAt: z.string(),
  closesAt: z.string(),
  open: z.boolean(),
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

export const businessProduct = z.object({
  id: objectId,
  name: z.string(),
  section: z.string(),
  price: money,
  stock: z.number().int(),
  available: z.boolean(),
});
export const businessProductsResponse = z.object({ products: z.array(businessProduct) });

export const riderResponse = z.object({
  id: objectId,
  vehicle: z.enum(VEHICLES),
  plate: z.string().nullable(),
  estate: z.enum(ESTATES),
  status: z.enum(RIDER_STATUSES),
});
