import { PROMOTION_TYPES, STOCK_REASONS } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import {
  country,
  decimal,
  money,
  point,
  recordId,
  ref,
  rules,
  stamps,
  uppercase,
  when,
  words,
} from '../database/columns';
import { model, type Doc } from '../database/model';
import { accounts } from './identity';
import { businesses, orders, products } from './marketplace';

export const promotions = pgTable(
  'promotions',
  {
    id: recordId(),
    country: country(),
    /** Missing for KIOSK's own promotions, which KIOSK pays for. */
    businessId: ref((): AnyPgColumn => businesses.id),
    name: text().notNull(),
    /** Missing for offers that apply by themselves. */
    code: uppercase(),
    type: text({ enum: PROMOTION_TYPES }).notNull(),
    /** Percent, shillings off, or the deal price. Unused for buy-one-get-one and free delivery. */
    value: decimal().notNull().default(0),
    productIds: words(),
    minSpend: money().notNull().default(0),
    estates: words(),
    firstOrderOnly: boolean().notNull().default(false),
    startsAt: when().notNull(),
    endsAt: when().notNull(),
    active: boolean().notNull().default(true),
    budget: money(),
    /** The most one order can save. */
    maxDiscount: money(),
    maxUses: integer(),
    perCustomer: integer(),
    spent: money().notNull().default(0),
    redemptions: integer().notNull().default(0),
    ...stamps,
  },
  (t) => [
    ...rules('promotions', t, {
      value_not_negative: sql`value >= 0`,
      redemptions_not_negative: sql`redemptions >= 0`,
      within_budget: sql`spent <= budget`,
    }),
    uniqueIndex('promotions_one_active_code')
      .on(t.country, t.code)
      .where(sql`${t.active}`),
    index().on(t.businessId, t.active),
  ],
);
export const Promotion = model(promotions);
export type PromotionDoc = Doc<typeof promotions>;

/** One row per phone per first-order code. The phone is a keyed hash, so it outlives the account safely. */
export const promotionUses = pgTable(
  'promotion_uses',
  {
    id: recordId(),
    country: country(),
    promotionId: ref(() => promotions.id).notNull(),
    phoneHash: text().notNull(),
    orderId: ref((): AnyPgColumn => orders.id).notNull(),
    ...stamps,
  },
  (t) => [...rules('promotion_uses', t), unique().on(t.promotionId, t.phoneHash)],
);
export const PromotionUse = model(promotionUses);

export const stockMoves = pgTable(
  'stock_moves',
  {
    id: recordId(),
    country: country(),
    /** Not a link: the history stays when the shop deletes the product. */
    productId: text().notNull(),
    businessId: ref((): AnyPgColumn => businesses.id).notNull(),
    change: integer().notNull(),
    reason: text({ enum: [...STOCK_REASONS, 'order', 'counter'] }).notNull(),
    balance: integer().notNull(),
    /** The size and colour, when each has a count of its own. */
    variant: text(),
    /** A person with an account, or a member of KIOSK's staff. */
    by: text().notNull(),
    ...stamps,
  },
  (t) => [
    ...rules('stock_moves', t, { balance_not_negative: sql`balance >= 0` }),
    index().on(t.businessId, t.createdAt.desc()),
    index().on(t.productId, t.createdAt.desc()),
  ],
);
export const StockMove = model(stockMoves, { appendOnly: 'Stock history' });

export const addresses = pgTable(
  'addresses',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    label: text().notNull(),
    estate: text().notNull(),
    /** Copied from the estate's zone, so an old address still reads right if zones change. */
    city: text(),
    region: text(),
    street: text(),
    /** How people find it: "opposite the supermarket". The one thing every address must have. */
    landmark: text().notNull(),
    building: text().notNull().default(''),
    house: text(),
    directions: text(),
    /** Whoever is at the door, if it isn't the person ordering. */
    phone: text(),
    location: point(),
    ...stamps,
  },
  (t) => [...rules('addresses', t), index().on(t.accountId)],
);
export const Address = model(addresses);
export type AddressDoc = Doc<typeof addresses>;

export const favourites = pgTable(
  'favourites',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    businessId: ref((): AnyPgColumn => businesses.id).notNull(),
    ...stamps,
  },
  (t) => [...rules('favourites', t), unique().on(t.accountId, t.businessId)],
);
export const Favourite = model(favourites);

/** Products someone has saved. A product the shop removes is gone from here too. */
export const savedProducts = pgTable(
  'saved_products',
  {
    id: recordId(),
    country: country(),
    accountId: ref((): AnyPgColumn => accounts.id).notNull(),
    productId: text()
      .references((): AnyPgColumn => products.id, { onDelete: 'cascade' })
      .notNull(),
    ...stamps,
  },
  (t) => [...rules('saved_products', t), unique().on(t.accountId, t.productId), index().on(t.productId)],
);
export const SavedProduct = model(savedProducts);

export interface Polygon {
  type: 'Polygon';
  coordinates: number[][][];
}
export const zones = pgTable(
  'zones',
  {
    id: recordId(),
    country: country(),
    estate: text().notNull(),
    city: text().notNull().default('Mombasa'),
    region: text().notNull().default('Mombasa'),
    /** Used for distances when a shop or customer has no GPS point. */
    centre: decimal().array(),
    polygon: jsonb().$type<Polygon>().notNull(),
    deliveryFee: money().notNull(),
    active: boolean().notNull().default(true),
    ...stamps,
  },
  (t) => [...rules('zones', t), unique().on(t.country, t.estate)],
);
export const Zone = model(zones);
export type ZoneDoc = Doc<typeof zones>;

/** Numbers that only one writer may change at a time: order numbers, budgets, work already done. */
export const counters = pgTable('counters', {
  id: text().primaryKey(),
  value: bigint({ mode: 'number' }).notNull(),
});
export const Counter = model(counters);
