import { z } from 'zod';
import { CATEGORY_KEYS, ESTATES, type Estate } from './constants';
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
  /** The fee from each estate when pricing by zone. Any left out use the fee saved on the zone. */
  zoneFees: z.partialRecord(z.enum(ESTATES), money).default({}),
  /** Extra charged for deliveries to these estates. */
  zoneExtra: z.partialRecord(z.enum(ESTATES), money).default({}),
  surge: z
    .strictObject({ on: flag(false), percent: percent.default(0), maxPercent: percent.default(50) })
    .prefault({}),
  /** Item total from which delivery is free. KIOSK pays, so it needs the subsidy budget. 0 turns it off. */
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
  /** The first delivery of a trip, by its distance from the shop. */
  firstDrop: z
    .strictObject({
      /** Never less than this, whatever the bands say. */
      minimum: amount(75),
      bands: z
        .array(z.strictObject({ upToKm: z.number().positive().max(100), pay: money }))
        .min(1)
        .refine((b) => b.every((x, i) => i === 0 || b[i - 1]!.upToKm < x.upToKm), 'Put distances in order')
        .default([
          { upToKm: 2, pay: 75 },
          { upToKm: 4, pay: 90 },
          { upToKm: 6, pay: 110 },
          { upToKm: 8, pay: 130 },
        ]),
      /** Added for each kilometre, or part of one, past the last band. */
      perKmBeyond: amount(20),
    })
    .prefault({}),
  /** Each further delivery on the same trip, worked out on its own from the distance and size it adds. */
  extraDrop: z
    .strictObject({
      base: amount(40),
      /** Kilometres from the drop before it that the base covers, and what each further one adds. */
      includedKm: z.number().min(0).max(100).default(0),
      perKm: amount(10),
      /** Items in the order that the base covers, and what each further one adds, up to a limit. */
      includedItems: z.number().int().min(0).max(1000).default(10),
      perExtraItem: amount(2),
      maxForItems: amount(40),
    })
    .prefault({}),
  failedDrop: amount(60),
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
  /** Deliveries a rider's payout usually covers, to share its charge between them. */
  deliveriesPerPayout: z.number().int().min(1).max(1000).default(10),
  /** What a delivery costs KIOSK to run besides rider pay: messages, maps, support, insurance. */
  operatingPerDelivery: amount(0),
  operatingPerKm: amount(0),
});

/**
 * What a delivery must earn, and how much KIOSK chooses to lose. A delivery that earns less than the minimum
 * is refused unless this budget covers the difference.
 */
export const deliveryMarginConfig = z.strictObject({
  minimumMargin: amount(0),
  subsidy: z
    .strictObject({
      on: flag(true),
      budget: amount(30_000),
      /** How often the budget starts again, by the calendar in Kenya. */
      period: z.enum(['day', 'month']).default('month'),
      maxPerOrder: amount(20),
    })
    .refine((x) => !x.on || (x.budget > 0 && x.maxPerOrder > 0), 'Set a budget and a most per order')
    .prefault({}),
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
  deliveryMargin: deliveryMarginConfig,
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
  deliveryMargin: 'Delivery margin and subsidies',
  checkout: 'Checkout and cash on delivery',
  referral: 'Referral rewards',
  loyalty: 'Loyalty points',
  promotions: 'Promotion limits',
  refunds: 'Refund policy',
  settlements: 'Settlement schedule',
  costs: 'Payment and delivery costs',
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
  trip: { km: number; from?: string | undefined; to?: string | undefined; zoneFee: number },
): DeliveryPrice | null {
  if (trip.km > config.maxKm) return null;
  let base = config.zoneFees[trip.from as Estate] ?? trip.zoneFee;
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

export interface RiderDrop {
  estate: string;
  /** From the shop, or from the drop before it. */
  km: number;
  /** How many items are in the order. */
  items: number;
  failed?: boolean;
  cancelled?: boolean;
}

/** The first delivery of a trip, by distance. */
export function firstDropPay({ firstDrop }: ConfigOf<'riderPay'>, km: number): number {
  const last = firstDrop.bands.at(-1)!;
  const pay =
    firstDrop.bands.find((b) => km <= b.upToKm)?.pay ??
    last.pay + Math.ceil(km - last.upToKm) * firstDrop.perKmBeyond;
  return Math.max(firstDrop.minimum, pay);
}

/** What a rider earns for a job. It never looks at what the customer paid for delivery. */
export function riderPay(
  config: ConfigOf<'riderPay'>,
  job: { drops: RiderDrop[]; at: Date; waitMinutes?: number },
): { total: number; lines: RiderPayLine[] } {
  const lines: RiderPayLine[] = [];
  const add = (label: string, value: number) => value > 0 && lines.push({ label, amount: value });
  const done: RiderDrop[] = [];
  // The way to a door nobody opened still had to be ridden, so it counts towards the next delivery.
  let ridden = 0;
  for (const d of job.drops) {
    if (d.cancelled) continue;
    ridden = Math.round((ridden + d.km) * 10) / 10;
    if (d.failed) continue;
    done.push({ ...d, km: ridden });
    ridden = 0;
  }
  const failed = job.drops.filter((d) => d.failed).length;
  const cancelled = job.drops.filter((d) => d.cancelled).length;
  const [first, ...extra] = done;
  if (first) add('First drop', firstDropPay(config, first.km));
  const rule = config.extraDrop;
  const sum = (of: (d: RiderDrop) => number) => extra.reduce((n, d) => n + of(d), 0);
  add('Extra drops', rule.base * extra.length);
  add(
    'Extra drops: distance',
    sum((d) => Math.ceil(Math.max(0, d.km - rule.includedKm)) * rule.perKm),
  );
  add(
    'Extra drops: large orders',
    sum((d) => Math.min(rule.maxForItems, Math.max(0, d.items - rule.includedItems) * rule.perExtraItem)),
  );
  add('Failed deliveries', config.failedDrop * failed);
  add('Cancelled after you accepted', config.cancelled * cancelled);
  add(
    'Area bonus',
    done.reduce((sum, d) => sum + (config.zoneBonus[d.estate as keyof typeof config.zoneBonus] ?? 0), 0),
  );
  const peak = config.peak.find((p) => within(job.at, p.from, p.to));
  if (peak) add('Peak time', peak.bonusPerDrop * done.length);
  add('Waiting', Math.max(0, (job.waitMinutes ?? 0) - config.freeWaitMinutes) * config.perWaitMinute);
  return { total: lines.reduce((sum, l) => sum + l.amount, 0), lines };
}

export interface DeliveryEconomics {
  /** What the customer is charged for delivery, before any promotion. */
  fee: number;
  riderPay: number;
  processing: number;
  operating: number;
  /** Fee less the three costs. Negative means KIOSK loses money on the delivery. */
  margin: number;
  /** What a subsidy must add for the delivery to earn the minimum. 0 when it earns enough alone. */
  shortfall: number;
}

/** What KIOSK makes on one delivery by its own riders. */
export function deliveryEconomics(
  config: { costs: ConfigOf<'costs'>; deliveryMargin: ConfigOf<'deliveryMargin'> },
  trip: { fee: number; riderPay: number; km: number; mpesa: boolean },
): DeliveryEconomics {
  const { costs, deliveryMargin } = config;
  // Rounded up, so a cost is never hidden by rounding.
  const collection = trip.mpesa ? (trip.fee * costs.collectionPercent) / 100 : 0;
  const processing = Math.ceil(
    Math.round((collection + costs.payoutFee / costs.deliveriesPerPayout) * 1e6) / 1e6,
  );
  const operating = costs.operatingPerDelivery + Math.ceil(trip.km) * costs.operatingPerKm;
  const margin = trip.fee - trip.riderPay - processing - operating;
  return {
    fee: trip.fee,
    riderPay: trip.riderPay,
    processing,
    operating,
    margin,
    shortfall: Math.max(0, deliveryMargin.minimumMargin - margin),
  };
}

/** Whether the budget, after what it has already paid this period, would cover a delivery this far short. */
export const subsidyCovers = (
  { subsidy }: ConfigOf<'deliveryMargin'>,
  used: number,
  shortfall: number,
): boolean =>
  shortfall === 0 || (subsidy.on && shortfall <= subsidy.maxPerOrder && used + shortfall <= subsidy.budget);

/** The settings that together decide whether a delivery makes money. */
export const MARGIN_KEYS = ['delivery', 'riderPay', 'costs', 'deliveryMargin'] as const;
export type MarginConfigs = { [K in (typeof MARGIN_KEYS)[number]]: ConfigOf<K> };

export interface MarginRow extends DeliveryEconomics {
  label: string;
  /** The distance in this row that earns least, which is the one shown. */
  km: number;
}

/**
 * What one delivery earns at every distance KIOSK serves, for a set of prices that may not be saved yet.
 * Each row is its worst case: one order on the trip, paid by M-Pesa, with no surge.
 */
export function marginTable(
  configs: MarginConfigs,
  zones: { estate: string; fee: number }[] = [],
): MarginRow[] {
  const { delivery, riderPay: pay } = configs;
  const edges = [...delivery.bands, ...pay.firstDrop.bands].map((b) => b.upToKm);
  const stops = [...new Set(edges.filter((km) => km < delivery.maxKm)), delivery.maxKm].sort((a, b) => a - b);
  const worst = (
    label: string,
    trip: { from?: string; to?: string; zoneFee?: number; free?: boolean; bonus?: number },
  ) =>
    stops.map((to, i): MarginRow => {
      const start = i ? stops[i - 1]! : 0;
      // Prices only step at a band or a whole kilometre past one, so these distances cover every case.
      const at = new Set([to]);
      for (const edge of edges) for (let km = edge + 1; km < to; km++) if (km > start) at.add(km);
      for (let km = Math.floor(start) + 1; km < to; km++) at.add(km);
      const rows = [...at].map((km): MarginRow => {
        const fee = trip.free
          ? 0
          : deliveryPrice(
              { ...delivery, surge: { ...delivery.surge, on: false } },
              { km, from: trip.from, to: trip.to, zoneFee: trip.zoneFee ?? 0 },
            )!.fee;
        const bonus = pay.zoneBonus[trip.to as Estate] ?? 0;
        const rider = firstDropPay(pay, km) + bonus + (trip.bonus ?? 0);
        return { label: '', km, ...deliveryEconomics(configs, { fee, riderPay: rider, km, mpesa: true }) };
      });
      const least = rows.reduce((a, b) => (b.margin < a.margin ? b : a));
      return { ...least, label: `${label}${start} to ${to} km` };
    });
  const least = (rows: MarginRow[]) => rows.reduce((a, b) => (b.margin < a.margin ? b : a));
  const special = ESTATES.filter((e) => delivery.zoneExtra[e] || pay.zoneBonus[e]);
  const peak = Math.max(0, ...pay.peak.map((p) => p.bonusPerDrop));
  const base =
    delivery.mode === 'distance'
      ? worst('', {})
      : zones.map((z) => least(worst(`From ${z.estate}, `, { from: z.estate, zoneFee: z.fee })));
  // Zone prices already differ by estate, so the smallest one stands for the rest.
  const lowest = zones.reduce<{ estate: string; fee: number } | undefined>(
    (a, b) =>
      !a ||
      (delivery.zoneFees[b.estate as Estate] ?? b.fee) < (delivery.zoneFees[a.estate as Estate] ?? a.fee)
        ? b
        : a,
    undefined,
  );
  return [
    ...base,
    ...special.map((to) =>
      least(worst(`To ${to}, `, { to, from: lowest?.estate ?? '', zoneFee: lowest?.fee ?? 0 })),
    ),
    ...(peak
      ? [
          least(
            worst('At peak times, ', { bonus: peak, from: lowest?.estate ?? '', zoneFee: lowest?.fee ?? 0 }),
          ),
        ]
      : []),
    ...(delivery.freeOver
      ? [least(worst(`Free delivery over KSh ${delivery.freeOver}, `, { free: true }))]
      : []),
  ];
}
