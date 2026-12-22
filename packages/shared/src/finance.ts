import { z } from 'zod';
import { CATEGORY_KEYS, ESTATES } from './constants';
import { money, timeOfDay } from './schemas/common';

/**
 * Every price and rate KIOSK staff can change. Defaults are the Mombasa launch values. Each change is
 * saved as a new version with a start date, and orders keep the amounts they were placed with.
 */

/** Percentages have at most two decimals, so they convert to whole basis points exactly. */
export const percent = z
  .number()
  .min(0)
  .max(100)
  .refine((n) => Math.abs(n * 100 - Math.round(n * 100)) < 1e-6, 'Use at most two decimals');
const flag = (value: boolean) => z.boolean().default(value);
const amount = (value: number) => money.max(1_000_000).default(value);

const ascending = (bands: { upTo: number | null }[]) =>
  bands.at(-1)?.upTo === null &&
  bands.every((b, i) => i === 0 || b.upTo === null || (bands[i - 1]!.upTo ?? Infinity) < b.upTo) &&
  bands.slice(0, -1).every((b) => b.upTo !== null);

export const deliveryConfig = z.strictObject({
  /** `distance` uses the bands; `zone` uses the fee of the business's estate. */
  mode: z.enum(['distance', 'zone']).default('distance'),
  bands: z
    .array(z.strictObject({ upToKm: z.number().positive().max(100), fee: money }))
    .min(1)
    .refine((b) => b.every((x, i) => i === 0 || b[i - 1]!.upToKm < x.upToKm), 'Put distances in order')
    .default([
      { upToKm: 2, fee: 60 },
      { upToKm: 4, fee: 80 },
      { upToKm: 6, fee: 110 },
      { upToKm: 8, fee: 140 },
    ]),
  /** Added for each kilometre, or part of one, past the last band. */
  perKmBeyond: amount(20),
  maxKm: z.number().positive().max(100).default(20),
  minimumFee: amount(60),
  /** Extra charged for deliveries to these estates. */
  zoneExtra: z.partialRecord(z.enum(ESTATES), money).default({}),
  surge: z
    .strictObject({ on: flag(false), percent: percent.default(0), maxPercent: percent.default(50) })
    .prefault({}),
  /** Item total from which delivery is free, paid for by KIOSK. 0 turns it off. */
  freeOver: amount(0),
});

export const serviceFeeConfig = z.strictObject({
  bands: z
    .array(z.strictObject({ upTo: money.nullable(), fee: money }))
    .min(1)
    .refine(ascending, 'Put amounts in order and leave the last one open')
    .default([
      { upTo: 499, fee: 10 },
      { upTo: 1500, fee: 15 },
      { upTo: null, fee: 20 },
    ]),
  /** A promotional waiver for everyone. */
  waived: flag(false),
});

export const riderPayConfig = z.strictObject({
  firstDrop: amount(150),
  extraDrop: amount(130),
  failedDrop: amount(60),
  /** Kilometres included in the drop payment, and what each further one adds. */
  includedKm: z.number().min(0).max(100).default(5),
  perExtraKm: amount(0),
  zoneBonus: z.partialRecord(z.enum(ESTATES), money).default({}),
  peak: z
    .array(z.strictObject({ from: timeOfDay, to: timeOfDay, bonusPerDrop: money }))
    .max(10)
    .default([]),
  /** Paid when an order is cancelled after a rider has accepted it. */
  cancelled: amount(0),
  freeWaitMinutes: z.number().int().min(0).max(120).default(10),
  perWaitMinute: amount(0),
  dailyBonus: z
    .strictObject({ drops: z.number().int().min(0).max(100).default(0), amount: amount(0) })
    .prefault({}),
  /** A rider holding this much cash gets no more cash orders until they hand it in. 0 means no limit. */
  cashLimit: amount(5000),
});

export const checkoutConfig = z.strictObject({
  cashOnDelivery: flag(true),
  /** 0 means no limit. */
  cashMaxOrder: amount(0),
  /** Failed cash deliveries before a customer must pay by M-Pesa. 0 turns it off. */
  cashBlockAfterFails: z.number().int().min(0).max(50).default(3),
  minimumOrder: amount(0),
});

export const referralConfig = z.strictObject({
  on: flag(true),
  referrerReward: amount(50),
  friendReward: amount(50),
  minimumOrder: amount(200),
  maxPerMonth: z.number().int().min(0).max(1000).default(20),
});

export const loyaltyConfig = z.strictObject({
  on: flag(true),
  /** One point for every this many shillings of items. */
  shillingsPerPoint: z.number().int().min(1).max(10_000).default(100),
  /** What one point is worth as KIOSK credit. */
  pointValue: z.number().int().min(0).max(1000).default(1),
  minimumRedeem: z.number().int().min(1).max(100_000).default(50),
  expiryDays: z.number().int().min(1).max(3650).default(365),
});

export const promotionLimitsConfig = z.strictObject({
  maxPercent: percent.default(80),
  maxDaysLong: z.number().int().min(1).max(365).default(90),
});

export const refundConfig = z.strictObject({
  windowDays: z.number().int().min(1).max(365).default(7),
  /** Whether a refund after delivery can include the service fee. */
  serviceFeeRefundable: flag(false),
});

export const settlementConfig = z.strictObject({
  /** 0 is Sunday. */
  businessDay: z.number().int().min(0).max(6).default(1),
  businessTime: timeOfDay.default('09:00'),
  riderTime: timeOfDay.default('21:00'),
  minimumPayout: money.min(10).max(1_000_000).default(100),
  /** Prepare payouts for approval on schedule. Money is only ever sent after a person approves. */
  automatic: flag(true),
  /** The person who prepares a batch can't also approve it. */
  twoPeople: flag(false),
});

export const costConfig = z.strictObject({
  /** What Safaricom charges to collect a payment, as a percentage. Set from your own tariff. */
  collectionPercent: percent.default(0),
  payoutFee: amount(0),
});

export const adConfig = z.strictObject({
  on: flag(false),
  perDay: z
    .strictObject({
      featured_store: amount(200),
      search: amount(150),
      featured_product: amount(100),
      home_banner: amount(500),
      category: amount(150),
    })
    .prefault({}),
});
export const AD_PLACEMENTS = [
  'featured_store',
  'search',
  'featured_product',
  'home_banner',
  'category',
] as const;
export type AdPlacement = (typeof AD_PLACEMENTS)[number];

export const PLANS = ['free', 'growth', 'pro', 'enterprise'] as const;
const plan = (name: string, price: number | null, benefits: string[]) =>
  z
    .strictObject({
      name: z.string().min(1).max(40).default(name),
      /** Null means the price is agreed with each business. */
      price: money.nullable().default(price),
      benefits: z.array(z.string().max(80)).max(20).default(benefits),
    })
    .prefault({});
export const subscriptionConfig = z.strictObject({
  on: flag(false),
  free: plan('Free', 0, ['Unlimited orders', 'Products and inventory', 'Sales and payouts']),
  growth: plan('Growth', 500, ['Advanced analytics', 'Promotional tools']),
  pro: plan('Business Pro', 1000, ['Everything in Growth', 'Advanced reporting', 'Multiple branches']),
  enterprise: plan('Enterprise', null, ['Everything in Business Pro', 'Agreed terms']),
});

export const catalogConfig = z.strictObject({
  /** Categories in the order customers see them; any left out follow in the usual order. */
  order: z.array(z.enum(CATEGORY_KEYS)).max(50).default([]),
  hidden: z.array(z.enum(CATEGORY_KEYS)).max(50).default([]),
});
/** The categories customers see, in order. */
export const shownCategories = (c: z.output<typeof catalogConfig>) =>
  [...new Set([...c.order, ...CATEGORY_KEYS])].filter((k) => !c.hidden.includes(k));

export const CONFIG = {
  delivery: deliveryConfig,
  serviceFee: serviceFeeConfig,
  riderPay: riderPayConfig,
  checkout: checkoutConfig,
  referral: referralConfig,
  loyalty: loyaltyConfig,
  promotions: promotionLimitsConfig,
  refunds: refundConfig,
  settlements: settlementConfig,
  costs: costConfig,
  ads: adConfig,
  subscriptions: subscriptionConfig,
  catalog: catalogConfig,
} as const;
export type ConfigKey = keyof typeof CONFIG;
export type ConfigOf<K extends ConfigKey> = z.output<(typeof CONFIG)[K]>;
export const CONFIG_KEYS = Object.keys(CONFIG) as [ConfigKey, ...ConfigKey[]];
export const CONFIG_LABELS: Record<ConfigKey, string> = {
  delivery: 'Delivery pricing',
  serviceFee: 'Customer service fee',
  riderPay: 'Rider pay',
  checkout: 'Checkout and cash on delivery',
  referral: 'Referral rewards',
  loyalty: 'Loyalty points',
  promotions: 'Promotion limits',
  refunds: 'Refund policy',
  settlements: 'Settlement schedule',
  costs: 'Payment processing costs',
  ads: 'Advertising',
  subscriptions: 'Business subscriptions',
  catalog: 'Categories',
};

/** Launch commission by category; anything not listed is 5%. */
export const LAUNCH_COMMISSION: Partial<Record<(typeof CATEGORY_KEYS)[number], number>> = {
  restaurants: 10,
  butchery: 7,
  bakery: 7,
  fashion: 8,
  beauty: 8,
};
export const DEFAULT_COMMISSION = 5;

/** A percentage of whole shillings, rounded to the nearest shilling using integers only. */
export const percentOf = (shillings: number, pct: number) =>
  Math.floor((shillings * Math.round(pct * 100) + 5000) / 10_000);

export function distanceKm(from: readonly number[], to: readonly number[]): number {
  const rad = Math.PI / 180;
  const dLat = (to[1]! - from[1]!) * rad;
  const dLng = (to[0]! - from[0]!) * rad;
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos(from[1]! * rad) * Math.cos(to[1]! * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.sqrt(a)) * 10) / 10;
}

export interface DeliveryPrice {
  fee: number;
  /** The part of the fee added by surge pricing, so it can be shown. */
  surge: number;
}

/** Null when it is too far to deliver. */
export function deliveryPrice(
  config: ConfigOf<'delivery'>,
  trip: { km: number; to?: string | undefined; zoneFee: number },
): DeliveryPrice | null {
  if (trip.km > config.maxKm) return null;
  let base = trip.zoneFee;
  if (config.mode === 'distance') {
    const last = config.bands.at(-1)!;
    base =
      config.bands.find((b) => trip.km <= b.upToKm)?.fee ??
      last.fee + Math.ceil(trip.km - last.upToKm) * config.perKmBeyond;
  }
  const extra = config.zoneExtra[trip.to as keyof typeof config.zoneExtra] ?? 0;
  const before = Math.max(config.minimumFee, base + extra);
  const { on, percent: pct, maxPercent } = config.surge;
  const surge = on ? percentOf(before, Math.min(pct, maxPercent)) : 0;
  return { fee: before + surge, surge };
}

export function serviceFee(config: ConfigOf<'serviceFee'>, subtotal: number): number {
  if (config.waived) return 0;
  return config.bands.find((b) => b.upTo === null || subtotal <= b.upTo)!.fee;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
/** Kenya has no daylight saving, so its clock is always UTC+3. */
export const kenyaMinutes = (at: Date) => (at.getUTCHours() * 60 + at.getUTCMinutes() + 180) % 1440;
const within = (at: Date, from: string, to: string) => {
  const [now, start, end] = [kenyaMinutes(at), minutesOf(from), minutesOf(to)];
  return start <= end ? now >= start && now < end : now >= start || now < end;
};

export interface RiderPayLine {
  label: string;
  amount: number;
}

/** What a rider earns for a job. It never looks at what the customer paid for delivery. */
export function riderPay(
  config: ConfigOf<'riderPay'>,
  job: {
    drops: { estate: string; failed?: boolean; cancelled?: boolean }[];
    km: number;
    at: Date;
    waitMinutes?: number;
  },
): { total: number; lines: RiderPayLine[] } {
  const lines: RiderPayLine[] = [];
  const add = (label: string, value: number) => value > 0 && lines.push({ label, amount: value });
  const done = job.drops.filter((d) => !d.failed && !d.cancelled);
  const failed = job.drops.filter((d) => d.failed).length;
  const cancelled = job.drops.filter((d) => d.cancelled).length;
  if (done.length) add('First drop', config.firstDrop);
  if (done.length > 1) add('Extra drops', config.extraDrop * (done.length - 1));
  add('Failed deliveries', config.failedDrop * failed);
  add('Cancelled after you accepted', config.cancelled * cancelled);
  if (done.length) add('Distance', Math.ceil(Math.max(0, job.km - config.includedKm)) * config.perExtraKm);
  add(
    'Area bonus',
    done.reduce((sum, d) => sum + (config.zoneBonus[d.estate as keyof typeof config.zoneBonus] ?? 0), 0),
  );
  const peak = config.peak.find((p) => within(job.at, p.from, p.to));
  if (peak) add('Peak time', peak.bonusPerDrop * done.length);
  add('Waiting', Math.max(0, (job.waitMinutes ?? 0) - config.freeWaitMinutes) * config.perWaitMinute);
  return { total: lines.reduce((sum, l) => sum + l.amount, 0), lines };
}
