import { z } from 'zod';
import {
  PAYMENT_METHODS,
  PAYMENT_PROVIDERS,
  READY_LANGUAGES,
  RISK_RULES,
  RISK_RULE_KEYS,
  type RiskRuleKey,
} from '@kiosk/shared-types';
import { categoryKey, estate, money, timeOfDay } from './schemas/common';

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
  /** Days to dispute an order, counted from when it ended. */
  disputeDays: z.number().int().min(1).max(365).default(30),
  /** Days to ask for a decision to be looked at again. */
  appealDays: z.number().int().min(1).max(365).default(14),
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
  order: z.array(categoryKey).max(200).default([]),
  hidden: z.array(categoryKey).max(200).default([]),
});
/** The order staff chose, then any category left out of it. */
export const inOrder = <T extends { key: string }>(order: readonly string[], all: readonly T[]): T[] =>
  [...new Set([...order, ...all.map((c) => c.key)])].flatMap((key) => all.find((c) => c.key === key) ?? []);

const window = z.strictObject({
  /** 0 is Sunday. A window past midnight belongs to the day it starts on. */
  days: z.array(z.number().int().min(0).max(6)).min(1, 'Choose the days').max(7),
  from: timeOfDay,
  to: timeOfDay,
});
const day = z.union([z.literal(''), z.iso.date()]).default('');
/**
 * Goods with a minimum age, such as alcohol. Nothing here is a statement of the law: staff fill in what somebody
 * qualified has checked for this country and each county, and until then nothing of the kind can be sold.
 */
export const restrictedConfig = z
  .strictObject({
    on: flag(false),
    minimumAge: z.number().int().min(18).max(30).default(18),
    /** What each licence a shop must hold is called. Every one of them has to be approved and in date. */
    licences: z.array(z.string().trim().min(3).max(80)).max(5).default([]),
    /** The regions where it may be sold, and when it may be handed over there. Nowhere else. */
    places: z
      .array(
        z.strictObject({
          region: z.string().trim().min(2).max(60),
          except: z.array(estate).max(200).default([]),
          hours: z.array(window).min(1, 'Add the hours').max(14),
        }),
      )
      .max(100)
      .refine((p) => new Set(p.map((x) => x.region)).size === p.length, 'List each region once')
      .default([]),
    /** What customers and shops agree to. It never replaces the licence or the ID check. */
    terms: z.string().trim().max(5000).default(''),
    legal: z
      .strictObject({
        /** The laws and local rules that were read. */
        source: z.string().trim().max(500).default(''),
        checkedBy: z.string().trim().max(120).default(''),
        checkedOn: day,
        /** Sales stop by themselves after this day unless somebody has checked again. */
        reviewBy: day,
      })
      .prefault({}),
  })
  .superRefine((c, ctx) => {
    if (!c.on) return;
    const need = (ok: unknown, path: (string | number)[], message: string) =>
      ok || ctx.addIssue({ code: 'custom', path, message });
    need(c.licences.length, ['licences'], 'Name the licence a shop needs');
    need(c.places.length, ['places'], 'Add a region where it may be sold, with its hours');
    need(c.terms.length >= 40, ['terms'], 'Write the terms people agree to');
    need(c.legal.source.length >= 10, ['legal', 'source'], 'Say which laws were checked');
    need(c.legal.checkedBy.length >= 3, ['legal', 'checkedBy'], 'Say who checked them');
    need(c.legal.checkedOn, ['legal', 'checkedOn'], 'Say when they were checked');
    need(c.legal.reviewBy > c.legal.checkedOn, ['legal', 'reviewBy'], 'Say when to check again');
  });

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
  /**
   * The largest refund, returned payment or credit each role may agree to, whether first or second. Someone with a
   * higher limit decides above it. A super admin has none.
   */
  refundLimits: z
    .strictObject({
      operations: amount(5000),
      finance: amount(50_000),
      /** Roles made in the console. */
      others: amount(1000),
    })
    .prefault({}),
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

/** Orders that go to somebody other than the buyer. */
export const recipientsConfig = z
  .strictObject({
    on: flag(true),
    /** Whether whoever receives it may be asked to pay in cash. Never for a gift. */
    cash: flag(false),
    /** Different people one buyer can order for in 24 hours before we text the buyer a code. 0 asks every time. */
    codeAfterPeople: z.number().int().min(0).max(100).default(3),
    /** A first order for someone new above this needs a code. */
    codeOver: amount(5000),
    /** The same after this many failed deliveries to other people in 30 days. */
    codeAfterFails: z.number().int().min(1).max(50).default(2),
    /** The most different people in 24 hours. */
    maxPeople: z.number().int().min(1).max(500).default(15),
  })
  .refine((c) => c.maxPeople >= c.codeAfterPeople, {
    path: ['maxPeople'],
    message: 'The most people can’t be lower than when a code is asked for',
  });

/** How shops open and close, everywhere in this country. Each shop's own hours are its own. */
export const openingConfig = z.strictObject({
  /** A shop counts as closing soon this long before it closes. */
  closingSoonMinutes: z.number().int().min(0).max(240).default(30),
  /** Whether shops may take orders for later. Each shop still has to switch it on. */
  scheduledOrders: flag(true),
  /** The longest a shop can open outside its hours at once. */
  maxExtraHours: z.number().int().min(1).max(24).default(12),
  /** Staff see a shop that has been paused or closed by hand for longer than this. */
  longPauseDays: z.number().int().min(1).max(90).default(3),
  /** Staff see a shop that is open but left this many orders unanswered in 24 hours. */
  missedOrders: z.number().int().min(1).max(50).default(3),
});

const riskRule = (key: RiskRuleKey) =>
  z
    .strictObject({
      on: flag(true),
      from: z.number().int().min(1).max(1000).default(RISK_RULES[key].from),
      points: z.number().int().min(1).max(100).default(RISK_RULES[key].points),
    })
    .prefault({});
/** What makes the program ask a person to look. It never does anything to anyone by itself. */
export const riskConfig = z
  .strictObject({
    on: flag(true),
    /** Staff are asked to look from this score, out of 100. */
    look: z.number().int().min(10).max(100).default(40),
    /** Shown first from this score. It always takes two different signs to get here. */
    high: z.number().int().min(20).max(100).default(70),
    rules: z
      .strictObject(
        Object.fromEntries(RISK_RULE_KEYS.map((k) => [k, riskRule(k)])) as Record<
          RiskRuleKey,
          ReturnType<typeof riskRule>
        >,
      )
      .prefault({}),
  })
  .refine((c) => c.high > c.look, { path: ['high'], message: 'High has to be above the score to look from' });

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
  restricted: restrictedConfig,
  languages: languageConfig,
  approvals: approvalConfig,
  features: featureConfig,
  messaging: messagingConfig,
  recipients: recipientsConfig,
  opening: openingConfig,
  risk: riskConfig,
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
  restricted: 'Alcohol and other age-restricted goods',
  languages: 'Languages',
  approvals: 'Second approvals',
  features: 'Switches',
  messaging: 'Message limits',
  recipients: 'Ordering for someone else',
  opening: 'Opening hours',
  risk: 'Warning signs',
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
export const LAUNCH_COMMISSION: Partial<Record<string, number>> = {
  restaurants: 10,
  butchery: 7,
  bakery: 7,
  fashion: 8,
  african_fashion: 8,
  beauty: 8,
};
export const DEFAULT_COMMISSION = 5;
