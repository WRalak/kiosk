import { z } from 'zod';
import {
  CATEGORY_ICONS,
  DELIVERY_MODES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RECIPIENT_NOTICES,
  RECIPIENT_REPORTS,
  SHORTAGE_STATUSES,
  VEHICLES,
} from '@kiosk/shared-types';
import { customerHours, moment, OPEN_STATES } from './hours';
import { categoryKey, isoDate, money, objectId, estate, phoneInput } from './common';

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
export const coordinates = z.strictObject({
  // Africa, with its islands. The apps only ever ask about places in one country.
  lng: z.number().min(-26).max(58),
  lat: z.number().min(-35).max(38),
});

// ---- Catalog ----

export const categoryInfo = z.object({
  key: categoryKey,
  label: z.string(),
  icon: z.enum(CATEGORY_ICONS),
  parent: categoryKey.nullable(),
  /** Selling here needs a licence and a buyer who is old enough. */
  restricted: z.boolean(),
});
export type CategoryInfo = z.infer<typeof categoryInfo>;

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
  category: categoryKey.optional(),
  subcategory: categoryKey.optional(),
  /** The neighbourhood it would go to. With this or `near`, only shops that can serve that place are listed. */
  to: estate.optional(),
  fulfilment: z.enum(['delivery', 'pickup']).default('delivery'),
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
export const nearQuery = catalogQuery.pick({ near: true, to: true });

export const businessCard = z.object({
  id: objectId,
  name: z.string(),
  category: categoryKey,
  subcategories: z.array(categoryKey),
  estate,
  landmark: z.string(),
  rating: z.number().nullable(),
  ratingCount: z.number().int(),
  distanceKm: z.number().nullable(),
  minutes: z.object({ from: z.number().int(), to: z.number().int() }),
  deliveryFee: money,
  minOrder: money,
  openNow: z.boolean(),
  status: z.enum(OPEN_STATES),
  /** When it opens again, if it isn't open and that is known. */
  opens: moment.nullable(),
  /** Whether its deliveries reach the place asked about. Null when no place was given. */
  delivers: z.boolean().nullable(),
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
  hours: customerHours,
  /** For apps from before `hours`: the earliest and latest of the week. */
  opensAt: z.string(),
  closesAt: z.string(),
  deliveryModes: z.array(z.enum(DELIVERY_MODES)),
  offers: z.array(z.string()),
  /** How far it delivers and to where. Null and empty mean as far as KIOSK goes. */
  radiusKm: z.number().nullable(),
  areas: z.array(z.string()),
  deliveryHours: z.object({ from: z.string(), to: z.string() }).nullable(),
  /** What the shop does about returns and exchanges, in its own words. */
  returnsPolicy: z.string().nullable(),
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
  variants: z.array(
    priced.extend({ size: z.string().nullable(), colour: z.string().nullable(), inStock: z.boolean() }),
  ),
  addons: z.array(priced),
  inStock: z.boolean(),
  prescription: z.boolean(),
  ageRestricted: z.boolean(),
  images: z.array(z.string()),
  fabric: z.string().nullable(),
  /** What the tailor needs to know, such as Chest or Length. */
  measurements: z.array(z.string()),
  /** Days it takes to make. Null for something ready to go. */
  makeDays: z.number().int().nullable(),
  /** The shop doesn't take this one back unless something is wrong with it. */
  finalSale: z.boolean(),
});
export const productsResponse = z.object({ products: z.array(catalogProduct) });
export const productSearchQuery = catalogQuery
  .pick({ near: true, to: true })
  .extend({ q: z.string().trim().min(2).max(60) });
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
  /** Only ever shown to whoever saved it. Shops are listed, and trips priced, from here. */
  location: coordinates.nullable(),
});
export const addressesResponse = z.object({ addresses: z.array(address) });

export const orderEvent = z.object({ status: z.enum(ORDER_STATUSES), at: isoDate });

// ---- Other people ----

/** A number nobody has: 0700 000 000, 0711 111 111 or 0712 345 678 typed to get past the form. */
const madeUp = (phone: string) => {
  const end = phone.slice(-7);
  return /^(\d)\1+$/.test(end) || ['1234567', '7654321', '0123456'].includes(end);
};
export const recipientPhone = phoneInput.refine((p) => !madeUp(p), 'Enter the number they really use');
/** Words for a person. A link or a phone number in one is how people are tricked into sending money. */
const personal = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .refine(
      (v) => !/https?:|www\.|\b[a-z0-9-]+\.(com|co|ke|net|org|me|ly|io|link|xyz)\b/i.test(v),
      'Take out the web address',
    )
    .refine((v) => !/(\d[\s.-]?){7,}/.test(v), 'Take out the phone number');
const who = {
  name: personal(60).pipe(z.string().min(2, 'Enter their name')),
  phone: recipientPhone,
  altPhone: z.union([z.literal(''), recipientPhone]).optional(),
};
const where = {
  estate,
  landmark: text(3, 160),
  street: text(0, 120).optional(),
  building: text(0, 120).default(''),
  house: text(0, 60).optional(),
  directions: text(0, 300).optional(),
  location: coordinates.optional(),
};
export const recipientBody = z.strictObject({
  ...who,
  ...where,
  /** Whether to keep them for next time. Otherwise they go once an order is placed. */
  keep: z.boolean().default(true),
});
export type RecipientBody = z.infer<typeof recipientBody>;
export const recipient = z.object({
  id: objectId,
  name: z.string(),
  phone: z.string(),
  altPhone: z.string().nullable(),
  estate,
  city: z.string().nullable(),
  region: z.string().nullable(),
  landmark: z.string(),
  street: z.string().nullable(),
  building: z.string(),
  house: z.string().nullable(),
  directions: z.string().nullable(),
  location: coordinates.nullable(),
  keep: z.boolean(),
  lastUsedAt: isoDate.nullable(),
});
export type Recipient = z.infer<typeof recipient>;
export const recipientsResponse = z.object({
  /** Whether KIOSK offers this now, and whether the recipient may be asked for cash. */
  on: z.boolean(),
  cash: z.boolean(),
  recipients: z.array(recipient),
});
const code = z.string().regex(/^\d{6}$/, 'Enter the 6-digit code');
export const changeRecipientBody = z.strictObject({ ...who, ...where, code: code.optional() });
export type ChangeRecipient = z.infer<typeof changeRecipientBody>;
export const confirmCodeResponse = z.object({ phone: z.string(), resendAfter: z.number().int() });

/** What a customer sees of the person they ordered for. */
export const orderRecipient = z.object({
  name: z.string(),
  phone: z.string(),
  altPhone: z.string().nullable(),
  gift: z.boolean(),
  message: z.string().nullable(),
  showSender: z.boolean(),
  /** Their private page. The buyer can pass it on if our SMS didn't arrive. */
  link: z.string().nullable(),
  notices: z.array(z.object({ kind: z.enum(RECIPIENT_NOTICES), sent: z.boolean(), at: isoDate })),
  /** What they told us from their page. */
  said: z.array(z.enum(RECIPIENT_REPORTS)),
  canChange: z.boolean(),
  /** Whether changing it needs a code from the buyer's own phone. */
  changeNeedsCode: z.boolean(),
});

const linkToken = z.string().regex(/^[\w-]{24}$/, 'This link isn’t right');
export const recipientLinkBody = z.strictObject({ token: linkToken });
export const recipientReportBody = z.strictObject({ token: linkToken, what: z.enum(RECIPIENT_REPORTS) });
/** All that somebody with the link can see: no prices, no payment, and nothing about the buyer but a name they agreed to show. */
export const recipientView = z.object({
  number: z.string(),
  recipient: z.string(),
  /** Null when the buyer asked not to be named. */
  from: z.string().nullable(),
  gift: z.boolean(),
  message: z.string().nullable(),
  /** Null for a chemist, whose name says too much. */
  shop: z.string().nullable(),
  /** Null for a gift, which is a surprise, and for a chemist. */
  items: z.array(z.object({ name: z.string(), qty: z.number().int() })).nullable(),
  estate: z.string(),
  status: z.enum(ORDER_STATUSES),
  history: z.array(orderEvent),
  scheduledFor: isoDate.nullable(),
  etaMinutes: z.number().int().nullable(),
  progress: z.number(),
  /** The rider's position is recent. */
  live: z.boolean(),
  rider: z.object({ name: z.string(), phone: z.string(), plate: z.string().nullable() }).nullable(),
  /** Until it is handed over. */
  pin: z.string().nullable(),
  /** Only when the buyer chose cash on delivery. */
  cashToPay: money.nullable(),
  idAge: z.number().int().nullable(),
  said: z.array(z.enum(RECIPIENT_REPORTS)),
});
export type RecipientView = z.infer<typeof recipientView>;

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
        /** One answer for each measurement the product asks for, with its unit. */
        measurements: z.record(z.string().max(40), z.string().trim().min(1).max(30)).optional(),
        qty: z.number().int().min(1).max(99),
      }),
    )
    .min(1, 'Your basket is empty')
    .max(50),
  fulfilment: z.enum(['delivery', 'pickup']),
  addressId: objectId.optional(),
  /** Somebody else it goes to, from the people this customer saved. Used in place of `addressId`. */
  recipientId: objectId.optional(),
  gift: z.boolean().default(false),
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
  /** A few words for the recipient. */
  message: personal(200).optional(),
  /** Whether the recipient is told who sent it. */
  showSender: z.boolean().default(true),
  /** Sent to the buyer's own phone, when the server asked for one with CONFIRM_NEEDED. */
  confirmCode: code.optional(),
  /** For goods with a minimum age: the person says they are old enough, and agrees to these terms. ID is checked too. */
  confirmAdult: z.boolean().default(false),
  acceptTerms: z.string().max(40).optional(),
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
  measurements: z.array(z.object({ label: z.string(), value: z.string() })),
  madeToOrder: z.boolean(),
  qty: z.number().int(),
  unitPrice: money,
});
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
  /** Days until the slowest thing in the basket is made. */
  makeDays: z.number().int().nullable(),
  /** Set when something in the basket has a minimum age. */
  restricted: z
    .object({ minimumAge: z.number().int(), terms: z.string(), version: z.string(), hours: z.string() })
    .nullable(),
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
    category: categoryKey,
    cover: z.string().nullable(),
  }),
  /** Who it goes to, when that isn't the customer. */
  recipientName: z.string().nullable().default(null),
});
/** Something the shop turned out not to have. */
export const shortage = z.object({
  id: objectId,
  line: z.number().int(),
  name: z.string(),
  qty: z.number().int(),
  offer: z.object({ name: z.string(), price: money, image: z.string().nullable() }).nullable(),
  /** What the customer pays less if it is left out, and if they take the other thing. */
  offLeft: money,
  offSwapped: money.nullable(),
  status: z.enum(SHORTAGE_STATUSES),
});
export const withShortages = {
  shortages: z.array(shortage).default([]),
  /** What the customer pays less than the total, for what was missing. */
  off: money.default(0),
};
export const shortageAnswerBody = z.strictObject({ answer: z.enum(['left_out', 'swapped', 'cancelled']) });
export const customerOrder = customerOrderSummary.extend({
  ...totals,
  items: z.array(orderItem),
  business: z.object({
    id: objectId,
    name: z.string(),
    category: categoryKey,
    cover: z.string().nullable(),
    estate: z.string(),
    landmark: z.string(),
    phone: z.string().nullable(),
    returnsPolicy: z.string().nullable(),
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
  /** Who is bringing it, when the shop sends its own staff. */
  carrier: z.string().nullable(),
  /** The youngest age it may be handed to. ID is checked at the door. */
  idAge: z.number().int().nullable(),
  history: z.array(orderEvent),
  reason: z.string().nullable(),
  rating: z.number().int().nullable(),
  /** Set only when a KIOSK rider brought it. */
  forRider: z.object({ rating: z.number().int().nullable() }).nullable().default(null),
  ...withShortages,
  canCancel: z.boolean(),
  recipient: orderRecipient.nullable().default(null),
});
export type CustomerOrder = z.infer<typeof customerOrder>;
export const customerOrdersQuery = z.strictObject({ view: z.enum(['active', 'past']).default('active') });
export const customerOrdersResponse = z.object({ orders: z.array(customerOrderSummary) });
const stars = z.number().int().min(1).max(5);
/** The shop, the rider who brought it, or both. Each once. */
export const rateOrderBody = z
  .strictObject({ rating: stars.optional(), rider: stars.optional() })
  .refine((b) => b.rating ?? b.rider, 'Choose how many stars');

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
  /** False for a gift, and for someone else’s order unless staff allow it: nobody else is asked for money. */
  cashAllowed: z.boolean(),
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
  /** Newer than the first apps. */
  orderId: objectId.optional(),
  orderNumber: z.string(),
  amount: money.nullable(),
  reason: z.string(),
  status: z.string(),
  at: isoDate,
});
export const refundsResponse = z.object({ refunds: z.array(refund) });
