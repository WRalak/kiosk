import { z } from 'zod';
import {
  CATEGORY_KEYS,
  DELIVERY_MODES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  VEHICLES,
} from '@kiosk/shared-types';
import { isoDate, money, objectId, estate, phoneInput } from './common';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
export const coordinates = z.strictObject({
  // Africa, with its islands. The apps only ever ask about places in one country.
  lng: z.number().min(-26).max(58),
  lat: z.number().min(-35).max(38),
});

// ---- Catalog ----

export const catalogQuery = z.strictObject({
  near: z
    .string()
    .regex(/^-?\d+(\.\d+)?,-?\d+(\.\d+)?$/, 'Use lng,lat')
    .transform((v) => {
      const [lng, lat] = v.split(',').map(Number);
      return { lng, lat };
    })
    .pipe(coordinates)
    .optional(),
  category: z.enum(CATEGORY_KEYS).optional(),
  q: z.string().trim().max(60).optional(),
  open: z.enum(['true', 'false']).optional(),
  offers: z.enum(['true', 'false']).optional(),
  /** Kilometres from `near`. */
  within: z.coerce.number().min(1).max(20).optional(),
  sort: z.enum(['recommended', 'nearest', 'rating', 'fastest']).default('recommended'),
  page: z.coerce.number().int().min(1).max(100).default(1),
});
export type CatalogQuery = z.infer<typeof catalogQuery>;
/** Lets a single shop, or saved shops, show the same distance and time as the search results. */
export const nearQuery = catalogQuery.pick({ near: true });

export const businessCard = z.object({
  id: objectId,
  name: z.string(),
  category: z.enum(CATEGORY_KEYS),
  estate,
  landmark: z.string(),
  rating: z.number().nullable(),
  ratingCount: z.number().int(),
  distanceKm: z.number().nullable(),
  minutes: z.object({ from: z.number().int(), to: z.number().int() }),
  deliveryFee: money,
  minOrder: money,
  openNow: z.boolean(),
  offer: z.string().nullable(),
  cover: z.string().nullable(),
});
export type BusinessCard = z.infer<typeof businessCard>;
export const businessesResponse = z.object({
  businesses: z.array(businessCard),
  total: z.number().int(),
  nextPage: z.number().int().nullable(),
});

export const storefrontResponse = businessCard.extend({
  opensAt: z.string(),
  closesAt: z.string(),
  deliveryModes: z.array(z.enum(DELIVERY_MODES)),
  offers: z.array(z.string()),
  sections: z.array(z.string()),
});

const priced = z.object({ label: z.string(), price: money });
export const catalogProduct = z.object({
  id: objectId,
  businessId: objectId,
  businessName: z.string(),
  name: z.string(),
  description: z.string(),
  section: z.string(),
  price: money,
  wasPrice: money.nullable(),
  variants: z.array(priced),
  addons: z.array(priced),
  inStock: z.boolean(),
  prescription: z.boolean(),
  ageRestricted: z.boolean(),
  images: z.array(z.string()),
});
export const productsResponse = z.object({ products: z.array(catalogProduct) });
export const productSearchQuery = z.strictObject({ q: z.string().trim().min(2).max(60) });
export const reviewsResponse = z.object({
  reviews: z.array(z.object({ rating: z.number().int(), name: z.string(), at: isoDate })),
});

// ---- Addresses ----

export const addressBody = z.strictObject({
  label: text(1, 40),
  estate,
  /** Everything but the landmark is optional: many homes have no street name or number. */
  landmark: text(3, 160),
  street: text(0, 120).optional(),
  building: text(0, 120).default(''),
  house: text(0, 60).optional(),
  directions: text(0, 300).optional(),
  phone: z.union([z.literal(''), phoneInput]).optional(),
  location: coordinates.optional(),
});
export const address = z.object({
  id: objectId,
  label: z.string(),
  estate,
  landmark: z.string(),
  building: z.string(),
  city: z.string().nullable(),
  region: z.string().nullable(),
  street: z.string().nullable(),
  house: z.string().nullable(),
  directions: z.string().nullable(),
  phone: z.string().nullable(),
  hasLocation: z.boolean(),
});
export const addressesResponse = z.object({ addresses: z.array(address) });

// ---- Orders ----

/**
 * What a customer may choose. Any price, total or status a client adds is dropped here; the server
 * works those out from the database.
 */
const basket = z.object({
  businessId: objectId,
  items: z
    .array(
      z.object({
        productId: objectId,
        variant: z.string().max(60).optional(),
        addons: z.array(z.string().max(60)).max(20).default([]),
        note: z.string().trim().max(200).optional(),
        qty: z.number().int().min(1).max(99),
      }),
    )
    .min(1, 'Your basket is empty')
    .max(50),
  fulfilment: z.enum(['delivery', 'pickup']),
  addressId: objectId.optional(),
  code: z.string().trim().toUpperCase().max(20).optional(),
  /** Spend KIOSK credit from invitations and points on this order. */
  useCredit: z.boolean().default(false),
});
export const quoteBody = basket;
export type Basket = z.infer<typeof basket>;

export const createOrderBody = basket.extend({
  /** Made by the app per checkout, so a double tap or a retry can't place two orders. */
  clientKey: z.uuid(),
  scheduledFor: isoDate.optional(),
  instructions: z.string().trim().max(300).optional(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  confirmAdult: z.boolean().default(false),
  /** The total the customer saw. If the real total differs, the order is refused so they can look again. */
  expectedTotal: money.optional(),
});
export type CreateOrder = z.infer<typeof createOrderBody>;

export const orderItem = z.object({
  productId: objectId,
  name: z.string(),
  variant: z.string().nullable(),
  addons: z.array(priced),
  note: z.string().nullable(),
  qty: z.number().int(),
  unitPrice: money,
});
export const orderEvent = z.object({ status: z.enum(ORDER_STATUSES), at: isoDate });
export const orderAddress = z.object({
  label: z.string(),
  estate: z.string(),
  landmark: z.string(),
  building: z.string(),
  city: z.string().nullable(),
  street: z.string().nullable(),
  house: z.string().nullable(),
  directions: z.string().nullable(),
  phone: z.string().nullable(),
});

const totals = {
  subtotal: money,
  deliveryFee: money,
  serviceFee: money,
  discount: money,
  credit: money,
  total: money,
};
export const quoteResponse = z.object({
  ...totals,
  code: z.string().nullable(),
  codeDiscount: money,
  minOrder: money,
  surge: money,
  distanceKm: z.number().nullable(),
  creditAvailable: money,
  cashAllowed: z.boolean(),
  items: z.array(z.object({ productId: objectId, unitPrice: money, lineTotal: money })),
});

export const customerOrderSummary = z.object({
  id: objectId,
  number: z.string(),
  status: z.enum(ORDER_STATUSES),
  paymentStatus: z.enum(PAYMENT_STATUSES),
  total: money,
  itemCount: z.number().int(),
  firstItem: z.string(),
  placedAt: isoDate,
  business: z.object({
    id: objectId,
    name: z.string(),
    category: z.enum(CATEGORY_KEYS),
    cover: z.string().nullable(),
  }),
});
export const customerOrder = customerOrderSummary.extend({
  ...totals,
  items: z.array(orderItem),
  business: z.object({
    id: objectId,
    name: z.string(),
    category: z.enum(CATEGORY_KEYS),
    cover: z.string().nullable(),
    estate: z.string(),
    landmark: z.string(),
    phone: z.string().nullable(),
  }),
  address: orderAddress.nullable(),
  instructions: z.string().nullable(),
  scheduledFor: isoDate.nullable(),
  paymentMethod: z.enum(PAYMENT_METHODS),
  deliveryMode: z.enum(DELIVERY_MODES).nullable(),
  /** Shown only here, to the customer, while the delivery is still to come. */
  deliveryPin: z.string().nullable(),
  rider: z
    .object({
      name: z.string(),
      phone: z.string(),
      vehicle: z.enum(VEHICLES),
      plate: z.string().nullable(),
      rating: z.number().nullable(),
    })
    .nullable(),
  history: z.array(orderEvent),
  reason: z.string().nullable(),
  rating: z.number().int().nullable(),
  canCancel: z.boolean(),
});
export type CustomerOrder = z.infer<typeof customerOrder>;
export const customerOrdersQuery = z.strictObject({ view: z.enum(['active', 'past']).default('active') });
export const customerOrdersResponse = z.object({ orders: z.array(customerOrderSummary) });
export const rateOrderBody = z.strictObject({ rating: z.number().int().min(1).max(5) });

// ---- Payments ----

export const startPaymentBody = z.strictObject({
  orderId: objectId,
  phone: z.string().max(20).optional(),
  /** To pay another way than the order says. */
  method: z.enum(PAYMENT_METHODS).optional(),
});
export const paymentStatusResponse = z.object({
  orderId: objectId,
  paymentStatus: z.enum(PAYMENT_STATUSES),
  paymentMethod: z.enum(PAYMENT_METHODS),
  amount: money,
  receipt: z.string().nullable(),
  /** Why the last attempt failed, in words for the customer. */
  message: z.string().nullable(),
  /** When the current prompt stops being worth waiting for. */
  waitUntil: isoDate.nullable(),
  /** The provider's page to finish on, for cards, bank transfers and USSD. */
  checkoutUrl: z.string().nullable(),
  simulated: z.boolean(),
});
export type PaymentStatusResponse = z.infer<typeof paymentStatusResponse>;
export const simulateBody = z.strictObject({ outcome: z.enum(['paid', 'wrong_pin']) });

export const refundBody = z.strictObject({
  orderId: objectId,
  /** Left out to report a problem without asking for money back. */
  amount: z.number().int().positive().optional(),
  reason: text(5, 500),
});
export const refund = z.object({
  id: objectId,
  orderNumber: z.string(),
  amount: money.nullable(),
  reason: z.string(),
  status: z.string(),
  at: isoDate,
});
export const refundsResponse = z.object({ refunds: z.array(refund) });
