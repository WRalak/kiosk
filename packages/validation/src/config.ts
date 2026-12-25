import { z } from 'zod';
import { CATEGORY_KEYS, PAYMENT_METHODS, PAYMENT_PROVIDERS, READY_LANGUAGES } from '@kiosk/shared-types';
import { estate, money, timeOfDay } from './schemas/common';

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
  zoneFees: z.record(estate, money).default({}),
  /** Extra charged for deliveries to these estates. */
  zoneExtra: z.record(estate, money).default({}),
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
  zoneBonus: z.record(estate, money).default({}),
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
  /** Ways to pay in the app. Each needs its provider set up; cash has its own switch below. */
  methods: z.array(z.enum(PAYMENT_METHODS)).max(PAYMENT_METHODS.length).default(['mpesa']),
  cashOnDelivery: flag(true),
  /** 0 means no limit. */
  cashMaxOrder: amount(0),
  /** Failed cash deliveries before a customer must pay by M-Pesa. 0 turns it off. */
  cashBlockAfterFails: z.number().int().min(0).max(50).default(3),
  minimumOrder: amount(0),
  /** Minutes a shop has to answer before KIOSK cancels the order. 0 leaves it to staff, who are warned. */
  acceptMinutes: z.number().int().min(0).max(240).default(0),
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
  /** For providers that charge differently, such as cards. Any left out use the percentage above. */
  providerPercent: z.partialRecord(z.enum(PAYMENT_PROVIDERS), percent).default({}),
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
      /** How often the budget starts again, by that country's calendar. */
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

/** Which languages the apps offer. English is always there, for any word that isn't translated yet. */
export const languageConfig = z.strictObject({
  on: z
    .array(z.enum(READY_LANGUAGES))
    .min(1)
    .refine((l) => l.includes('en'), 'Keep English')
    .default(['en', 'sw']),
});

/** When one person's word isn't enough. Deleting an account and handing over data always need two people. */
export const approvalConfig = z.strictObject({
  /** A refund, returned payment, credit or matched payment above this needs a second person. */
  refundOver: amount(5000),
  /** The same for ledger corrections and answers about unconfirmed payouts. 0 means every one. */
  correctionOver: amount(0),
  /** Publishing prices, commission and other rates that move money. */
  pricing: flag(true),
  /** Making someone a super admin, changing a role, or bringing a closed staff account back. */
  staff: flag(true),
  /** A message to more people than this. */
  messageOver: z.number().int().min(0).max(1_000_000).default(500),
  /** A code KIOSK pays for, with a budget above this. */
  promotionOver: amount(5000),
  /** A request nobody has answered after this long is dropped. */
  expireHours: z.number().int().min(1).max(168).default(24),
});

/** Switches staff can throw. Each one is checked by the API where it matters. */
export const featureConfig = z.strictObject({
  /** Off stops new orders everywhere, for an emergency. Orders already placed carry on. */
  ordering: flag(true),
  /** What customers are told while ordering is off. */
  orderingNote: z.string().trim().min(3).max(160).default('KIOSK is taking a short break. Try again soon.'),
  businessApplications: flag(true),
  riderApplications: flag(true),
});

export const messagingConfig = z.strictObject({
  /** Promotions one person can get in seven days. Outages and service messages aren't counted. */
  promotionsPerWeek: z.number().int().min(0).max(20).default(2),
  /** Nothing but outages goes out between these times, on that country's clock. */
  quietFrom: timeOfDay.default('20:00'),
  quietTo: timeOfDay.default('08:00'),
});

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
  languages: languageConfig,
  approvals: approvalConfig,
  features: featureConfig,
  messaging: messagingConfig,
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
  languages: 'Languages',
  approvals: 'Second approvals',
  features: 'Switches',
  messaging: 'Message limits',
};
/** These move money, so publishing them needs a second person while `approvals.pricing` is on. */
export const FINANCIAL_KEYS: readonly ConfigKey[] = [
  'delivery',
  'serviceFee',
  'riderPay',
  'deliveryMargin',
  'referral',
  'loyalty',
  'promotions',
  'refunds',
  'settlements',
  'costs',
  'ads',
  'subscriptions',
];

/** Launch commission by category; anything not listed is 5%. */
export const LAUNCH_COMMISSION: Partial<Record<(typeof CATEGORY_KEYS)[number], number>> = {
  restaurants: 10,
  butchery: 7,
  bakery: 7,
  fashion: 8,
  beauty: 8,
};
export const DEFAULT_COMMISSION = 5;
