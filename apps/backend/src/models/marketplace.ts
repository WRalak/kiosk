import { HOUR_CHANGES, PAUSE_KINDS, type Period, type SpecialDay } from '@kiosk/validation';
import {
  BUSINESS_STATUSES,
  CATEGORY_ICONS,
  COUNTER_METHODS,
  DELIVERY_MODES,
  ORDER_STATUSES,
  PAYMENT_METHODS,
  PAYMENT_STATUSES,
  RIDER_STATUSES,
  STAFF_ROLES,
  VEHICLES,
  type OrderStatus,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, unique, type AnyPgColumn } from 'drizzle-orm/pg-core';
import {
  country,
  decimal,
  list,
  money,
  point,
  recordId,
  ref,
  rules,
  signed,
  stamps,
  together,
  when,
  words,
} from '../database/columns';
import { model, type Doc } from '../database/model';
import { commissionRules } from './finance';
import { accounts } from './identity';

export interface Document {
  type: string;
  fileKey: string;
  verified: boolean;
  expiresAt?: Date | undefined;
}
export interface Priced {
  label: string;
  price: number;
}
/** A size, a colour, or both. `stock` is there only when the shop counts each one, and then `products.stock` is the sum. */
export interface Variant extends Priced {
  size?: string | undefined;
  colour?: string | undefined;
  stock?: number | undefined;
}

/** The kinds of shop, and what is under each. Staff add to it, so nothing in the code may assume it is complete. */
export const categories = pgTable(
  'categories',
  {
    id: recordId(),
    key: text().notNull().unique(),
    label: text().notNull(),
    icon: text({ enum: CATEGORY_ICONS }).notNull(),
    parentKey: ref((): AnyPgColumn => categories.key),
    /** Selling here needs a licence and a buyer who is old enough. */
    restricted: boolean().notNull().default(false),
    /** Off means that nobody can choose it. Shops that have it keep it. */
    active: boolean().notNull().default(true),
    sort: integer().notNull().default(0),
    ...stamps,
  },
  (t) => rules('categories', t, { key_shape: sql`key ~ '^[a-z][a-z0-9_]{1,39}$'` }),
);
export const CategoryRow = model(categories);

export const businesses = pgTable(
  'businesses',
  {
    id: recordId(),
    country: country(),
    name: text().notNull(),
    category: ref(() => categories.key).notNull(),
    subcategories: words(),
    estate: text().notNull(),
    landmark: text().notNull(),
    location: point(),
    opensAt: text().notNull(),
    closesAt: text().notNull(),
    /** Off is closed until somebody at the shop opens it again. */
    open: boolean().notNull().default(false),
    /** Its hours on each day. Empty means `opensAt` to `closesAt` every day, as when it registered. */
    week: list<{ day: number; periods: Period[] }>(),
    /** Holidays and other days that aren't like the rest of the week. */
    specialDays: list<SpecialDay>(),
    /** Only when it isn't the usual one of its country. */
    timezone: text(),
    /** Closed by hand. With an end it is over by itself, so nothing has to run then. */
    'pause.kind': text({ enum: PAUSE_KINDS }),
    'pause.since': when(),
    'pause.until': when(),
    'pause.note': text(),
    /** Opened by hand outside its hours, until then. */
    openUntil: when(),
    /** Customers may order now for later. Off until the shop switches it on. */
    takesScheduled: boolean().notNull().default(false),
    minOrder: money().notNull().default(0),
    deliveryModes: text({ enum: DELIVERY_MODES }).array().notNull(),
    till: text().notNull(),
    tillKind: text({ enum: ['till', 'paybill'] })
      .notNull()
      .default('till'),
    /** Shown to customers who have an order here. Never the owner's sign-in number unless they choose it. */
    phone: text(),
    kraPin: text().notNull(),
    status: text({ enum: BUSINESS_STATUSES }).notNull().default('pending'),
    /** A photo URL, or `art:<name>` for an illustration that ships with the app. */
    cover: text(),
    rating: decimal(),
    ratingCount: integer().notNull().default(0),
    /** Owned by a store-review login: hidden from everyone else. */
    review: boolean().notNull().default(false),
    documents: list<Document>('expiresAt'),
    /** The shop this one is a branch of. Each branch has its own stock, staff, till and approval. */
    parentId: ref((): AnyPgColumn => businesses.id),
    /** Staff have paused payouts, for example during a dispute. */
    payoutHold: boolean().notNull().default(false),
    /** Chosen by KIOSK to be shown first, until this time. Nobody pays for it: paid places are campaigns. */
    featuredUntil: when(),
    /** How far it delivers. Without it, as far as KIOSK goes. */
    radiusKm: decimal(),
    /** The only neighbourhoods it delivers to. Empty means any within reach. */
    areas: words(),
    'deliveryHours.from': text(),
    'deliveryHours.to': text(),
    returnsPolicy: text(),
    /** KIOSK paused it because a licence ran out, so a new one brings it back. */
    licenceStop: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [
    ...rules('businesses', t, {
      rating_range: sql`rating between 0 and 5`,
      radius_range: sql`radius_km > 0`,
      pause: sql`pause_kind is not null or (pause_since is null and pause_until is null and pause_note is null)`,
      delivery_hours: together(t['deliveryHours.from'], t['deliveryHours.to']),
    }),
    index().using('gist', t.location),
    index().on(t.country, t.status, t.category, t.estate),
    index().on(t.parentId),
  ],
);
export const Business = model(businesses);
export type BusinessDoc = Doc<typeof businesses>;

/** Every change to when a shop is open, by the shop or by KIOSK. Times are in the shop's own zone. */
export const shopHourChanges = pgTable(
  'shop_hour_changes',
  {
    id: recordId(),
    country: country(),
    businessId: ref(() => businesses.id).notNull(),
    /** An account of the shop's staff, or a member of KIOSK's. */
    by: text().notNull(),
    byKind: text({ enum: ['business', 'staff'] }).notNull(),
    kind: text({ enum: HOUR_CHANGES }).notNull(),
    before: text().notNull(),
    after: text().notNull(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [...rules('shop_hour_changes', t), index().on(t.businessId, t.at.desc())],
);
export const ShopHourChange = model(shopHourChanges, { appendOnly: 'The history of a shop’s hours' });

export const staff = pgTable(
  'staff',
  {
    id: recordId(),
    country: country(),
    businessId: ref(() => businesses.id).notNull(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    staffRole: text({ enum: STAFF_ROLES }).notNull(),
    active: boolean().notNull().default(true),
    ...stamps,
  },
  (t) => [...rules('staff', t), unique().on(t.businessId, t.accountId), index().on(t.accountId)],
);
export const Staff = model(staff);

export const riders = pgTable(
  'riders',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id)
      .notNull()
      .unique(),
    vehicle: text({ enum: VEHICLES }).notNull(),
    plate: text(),
    estate: text().notNull(),
    status: text({ enum: RIDER_STATUSES }).notNull().default('offline'),
    lastLocation: point(),
    lastSeenAt: when(),
    rating: decimal(),
    ratingCount: integer().notNull().default(0),
    onTimePct: decimal(),
    cashInHand: money().notNull().default(0),
    suspended: boolean().notNull().default(false),
    drops: integer().notNull().default(0),
    lateDrops: integer().notNull().default(0),
    documents: list<Document>('expiresAt'),
    /** Who KIOSK tells if the rider asks for help. */
    'emergency.name': text(),
    'emergency.phone': text(),
    /** The only neighbourhoods they take jobs from. Empty means any near them. */
    areas: words(),
    /** The M-Pesa number they are paid on, once staff have checked it. Without it, the one they sign in with. */
    payPhone: text(),
    payoutHold: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [
    ...rules('riders', t, {
      rating_range: sql`rating between 0 and 5`,
      on_time_range: sql`on_time_pct between 0 and 100`,
      emergency: together(t['emergency.name'], t['emergency.phone']),
    }),
    index().on(t.country, t.status, t.lastSeenAt),
  ],
);
export const Rider = model(riders);
export type RiderDoc = Doc<typeof riders>;

export const products = pgTable(
  'products',
  {
    id: recordId(),
    country: country(),
    businessId: ref(() => businesses.id).notNull(),
    name: text().notNull(),
    description: text().notNull().default(''),
    section: text().notNull(),
    price: money().notNull(),
    wasPrice: money(),
    variants: list<Variant>(),
    addons: list<Priced>(),
    stock: integer().notNull().default(0),
    lowStockAt: integer().notNull().default(0),
    available: boolean().notNull().default(true),
    /** Hidden by KIOSK staff; the business can't show it again. */
    blocked: boolean().notNull().default(false),
    /** How many people have reported it since staff last looked. */
    reports: integer().notNull().default(0),
    images: words(),
    'flags.prescription': boolean().notNull().default(false),
    'flags.ageRestricted': boolean().notNull().default(false),
    /** Staff looked, and it only sounds like something with a minimum age. */
    'flags.ageCleared': boolean().notNull().default(false),
    fabric: text(),
    measurements: words(),
    /** Made after someone orders, in this many days. It has no stock to run out of. */
    makeDays: integer(),
    finalSale: boolean().notNull().default(false),
    ...stamps,
  },
  (t) => [
    ...rules('products', t, {
      stock_left: sql`stock >= 0`,
      low_stock_at_not_negative: sql`low_stock_at >= 0`,
      make_days_range: sql`make_days between 1 and 120`,
    }),
    index().on(t.businessId, t.section, t.name),
  ],
);
export const Product = model(products);
/** Something made after it is ordered has no stock to run low. */
export const RUNNING_LOW = sql`(${products.stock} <= ${products.lowStockAt} and ${products.makeDays} is null)`;
export type ProductDoc = Doc<typeof products>;

export const productReports = pgTable(
  'product_reports',
  {
    id: recordId(),
    country: country(),
    productId: text()
      .notNull()
      .references(() => products.id, { onDelete: 'cascade' }),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    reason: text().notNull(),
    ...stamps,
  },
  (t) => [...rules('product_reports', t), unique().on(t.productId, t.accountId)],
);
export const ProductReport = model(productReports);

/** What was bought, as it was that day. A later change to the product changes nothing here. */
export interface OrderItem {
  productId: string;
  name: string;
  variant?: string | undefined;
  addons: Priced[];
  note?: string | undefined;
  /** The customer's own, so they go when the account does. */
  measurements?: { label: string; value: string }[] | undefined;
  /** Nothing was taken from stock for it. */
  madeToOrder?: boolean | undefined;
  qty: number;
  unitPrice: number;
}
export interface OrderPromotion {
  promotionId: string;
  amount: number;
  funder: 'business' | 'kiosk';
}

export const orders = pgTable(
  'orders',
  {
    id: recordId(),
    country: country(),
    number: text().notNull().unique(),
    customerId: ref((): AnyPgColumn => accounts.id).notNull(),
    businessId: ref(() => businesses.id).notNull(),
    items: list<OrderItem>(),
    subtotal: money().notNull(),
    deliveryFee: money().notNull(),
    /** The part of the delivery fee that is surge pricing. */
    surge: money().notNull().default(0),
    distanceKm: decimal(),
    /** What KIOSK expected to make on the delivery when it accepted the order. Missing when no KIOSK rider can. */
    'economics.fee': money(),
    'economics.riderPay': money(),
    'economics.processing': money(),
    'economics.operating': money(),
    'economics.margin': signed(),
    'economics.shortfall': money(),
    'economics.minimumMargin': money(),
    /** Set only when the promotional budget covers part of the delivery. */
    'subsidy.reserved': money(),
    /** What it needed once the trip ended; the rest goes back to the budget. */
    'subsidy.used': money().$type<number | undefined>(),
    /** Which day's or month's budget it came from. */
    'subsidy.budget': text(),
    serviceFee: money().notNull().default(0),
    /** KIOSK credit used, already taken off `total`. */
    credit: money().notNull().default(0),
    /** What the customer saves: the sum of `promotions`. */
    discount: money().notNull(),
    promotions: list<OrderPromotion>(),
    code: text(),
    /** Fixed when the order is placed, so a later rate change can't alter it. */
    commissionPct: decimal().notNull().default(0),
    commission: money().notNull().default(0),
    commissionRuleId: ref((): AnyPgColumn => commissionRules.id),
    /** Placed by a store reviewer: kept out of the books. */
    review: boolean().notNull().default(false),
    /** Reasons staff may want to look at this order. */
    flags: words(),
    total: money().notNull(),
    slot: text({ enum: ['now', 'scheduled'] })
      .notNull()
      .default('now'),
    scheduledFor: when(),
    /** Copied from the customer's address when ordering. Missing for pickup. */
    'address.label': text(),
    'address.estate': text(),
    'address.city': text().$type<string | undefined>(),
    'address.region': text().$type<string | undefined>(),
    'address.street': text().$type<string | undefined>(),
    'address.landmark': text(),
    'address.building': text().$type<string | undefined>(),
    'address.house': text().$type<string | undefined>(),
    'address.directions': text().$type<string | undefined>(),
    'address.phone': text().$type<string | undefined>(),
    'address.location': point().$type<ReturnType<typeof point>['_']['data'] | undefined>(),
    /**
     * Who receives it, when that isn't the customer, who still places it, pays for it and gets any refund. Their address
     * is `address`, like any other order's.
     */
    'recipient.name': text().$type<string | undefined>(),
    'recipient.phone': text().$type<string | undefined>(),
    'recipient.altPhone': text().$type<string | undefined>(),
    'recipient.gift': boolean(),
    'recipient.message': text().$type<string | undefined>(),
    'recipient.showSender': boolean(),
    /** A keyed hash, to see how many different people somebody orders for without reading their numbers. */
    'recipient.phoneHash': text().$type<string | undefined>(),
    /** Goes up when the person or their number changes, which ends the old link and the old PIN. */
    'recipient.version': integer(),
    /** Hidden. The link itself is never stored. */
    recipientLinkHash: text().unique(),
    instructions: text(),
    paymentMethod: text({ enum: PAYMENT_METHODS }).notNull(),
    paymentStatus: text({ enum: PAYMENT_STATUSES }).notNull().default('unpaid'),
    paymentStartedAt: when(),
    status: text({ enum: ORDER_STATUSES }).notNull().default('pending'),
    history: list<{ status: OrderStatus; at: Date }>('at'),
    deliveryMode: text({ enum: DELIVERY_MODES }),
    riderId: ref(() => riders.id),
    /** Who is bringing it, when the shop sends its own staff. */
    carrierId: ref(() => staff.id),
    /** The youngest age it may be handed to, fixed when it was placed. Missing for ordinary goods. */
    idAge: integer(),
    /** When whoever handed it over said they had looked at ID. */
    idCheckedAt: when(),
    /** Hidden: read only where a PIN is checked, and never leaves the API. */
    deliveryPinHash: text(),
    proofPhotoKey: text(),
    failReason: text(),
    /** Why the business rejected or cancelled it. */
    closeReason: text(),
    rating: integer(),
    /** For the KIOSK rider who brought it. */
    riderRating: integer(),
    ratedAt: when(),
    deliveredAt: when(),
    clientKey: text(),
    refundRequests: integer().notNull().default(0),
    /** The steps the customer, and `arrived` for the shop, have already heard about, so nobody is told twice. */
    told: words(),
    ...stamps,
  },
  (t) => [
    ...rules('orders', t, {
      rating_range: sql`rating between 1 and 5`,
      rider_rating_range: sql`rider_rating between 1 and 5`,
      commission_range: sql`commission_pct between 0 and 100`,
      adds_up: sql`total = subtotal + delivery_fee + service_fee - discount - credit`,
      economics: together(
        t['economics.fee'],
        t['economics.riderPay'],
        t['economics.processing'],
        t['economics.operating'],
        t['economics.margin'],
        t['economics.shortfall'],
        t['economics.minimumMargin'],
      ),
      subsidy: together(t['subsidy.reserved'], t['subsidy.budget']),
      recipient: together(t['recipient.gift'], t['recipient.showSender'], t['recipient.version']),
    }),
    index()
      .on(t['recipient.phoneHash'], t.createdAt.desc())
      .where(sql`${t['recipient.phoneHash']} is not null`),
    unique().on(t.customerId, t.clientKey),
    index().on(t.businessId, t.createdAt.desc()),
    index().on(t.customerId, t.createdAt.desc()),
    index().on(t.riderId, t.createdAt.desc()),
    index().on(t.country, t.createdAt.desc()),
    index().on(t.status, t.paymentStatus, t.createdAt),
    index().on(t.status, t.updatedAt),
    index()
      .on(t.deliveredAt.desc())
      .where(sql`${t.deliveredAt} is not null`),
  ],
);
export const Order = model(orders, { hidden: ['deliveryPinHash', 'recipientLinkHash'] });
export type OrderDoc = Doc<typeof orders>;

/** A sale made at the counter, outside KIOSK. The shop's own record: none of this money is KIOSK's. */
export const counterSales = pgTable(
  'counter_sales',
  {
    id: recordId(),
    country: country(),
    businessId: ref(() => businesses.id).notNull(),
    by: ref((): AnyPgColumn => accounts.id).notNull(),
    clientKey: text().notNull(),
    items: list<{
      productId?: string | undefined;
      variant?: string | undefined;
      madeToOrder?: boolean | undefined;
      name: string;
      qty: number;
      total: number;
    }>(),
    total: money().notNull(),
    method: text({ enum: COUNTER_METHODS }).notNull(),
    reference: text(),
    note: text(),
    /** Undone by mistake or by the customer. It stays in the list, crossed out. */
    voidedAt: when(),
    voidedBy: ref((): AnyPgColumn => accounts.id),
    ...stamps,
  },
  (t) => [
    ...rules('counter_sales', t),
    unique().on(t.businessId, t.clientKey),
    // One M-Pesa message can't be shown for two sales.
    unique().on(t.businessId, t.reference),
    index().on(t.businessId, t.createdAt.desc()),
  ],
);
export const CounterSale = model(counterSales);

export interface GroupItem {
  productId: string;
  variant?: string | undefined;
  addons: string[];
  note?: string | undefined;
  measurements?: Record<string, string> | undefined;
  qty: number;
}
/** People choosing together from one shop. The host takes it all to their own basket, and it goes after a day. */
export const groupBaskets = pgTable(
  'group_baskets',
  {
    id: recordId(),
    country: country(),
    code: text().notNull().unique(),
    hostId: ref((): AnyPgColumn => accounts.id).notNull(),
    businessId: ref(() => businesses.id).notNull(),
    status: text({ enum: ['open', 'closed'] })
      .notNull()
      .default('open'),
    people: list<{ accountId: string; items: GroupItem[] }>(),
    expiresAt: when().notNull(),
    ...stamps,
  },
  (t) => rules('group_baskets', t),
);
export const GroupBasket = model(groupBaskets, { expires: ['expiresAt', 0] });
