import type { Role } from './constants';

/** What a dispute can be about, for each app. The first list a role finds itself in is the one it may use. */
export const DISPUTE_CATEGORIES = {
  not_received: { label: 'Marked as delivered but never arrived', by: ['customer'] },
  missing_items: { label: 'Something was missing', by: ['customer'] },
  wrong_items: { label: 'Wrong items', by: ['customer'] },
  damaged: { label: 'Damaged or bad quality', by: ['customer'] },
  overcharged: { label: 'Charged the wrong amount', by: ['customer'] },
  refund_problem: { label: 'A problem with a refund', by: ['customer'] },
  false_claim: { label: 'The customer’s claim isn’t true', by: ['business', 'rider'] },
  not_collected: { label: 'The rider never brought it, or took too long', by: ['business'] },
  returned_goods: { label: 'Goods came back damaged or not at all', by: ['business'] },
  payout: { label: 'A payout or a deduction', by: ['business', 'rider'] },
  shop_problem: { label: 'The shop wasn’t ready or gave the wrong order', by: ['rider'] },
  customer_absent: { label: 'The customer wasn’t there or refused it', by: ['rider'] },
  rider_conduct: { label: 'How the rider behaved', by: ['customer', 'business'] },
  shop_conduct: { label: 'How the shop behaved', by: ['customer', 'rider'] },
  customer_conduct: { label: 'How the customer behaved', by: ['business', 'rider'] },
  other: { label: 'Something else', by: ['customer', 'business', 'rider'] },
} as const satisfies Record<string, { label: string; by: readonly Role[] }>;
export type DisputeCategory = keyof typeof DISPUTE_CATEGORIES;
export const DISPUTE_CATEGORY_KEYS = Object.keys(DISPUTE_CATEGORIES) as [
  DisputeCategory,
  ...DisputeCategory[],
];
export const categoriesOf = (role: Role): DisputeCategory[] =>
  DISPUTE_CATEGORY_KEYS.filter((k) => (DISPUTE_CATEGORIES[k].by as readonly Role[]).includes(role));
/** Not about one order. */
export const NO_ORDER_NEEDED: readonly DisputeCategory[] = ['payout', 'other'];

/** How a dispute or an appeal ended. `not_recorded` is only for those from before decisions were kept. */
export const DISPUTE_DECISIONS = {
  upheld: 'Agreed',
  partly: 'Partly agreed',
  not_upheld: 'Not agreed',
  withdrawn: 'Taken back by them',
  no_finding: 'Can’t be known',
  not_recorded: 'Not recorded',
} as const;
export type DisputeDecision = keyof typeof DISPUTE_DECISIONS;
export const DISPUTE_DECISION_KEYS = Object.keys(DISPUTE_DECISIONS) as [
  DisputeDecision,
  ...DisputeDecision[],
];
/** The ones a person can choose. */
export const DECIDABLE = ['upheld', 'partly', 'not_upheld', 'withdrawn', 'no_finding'] as const;
export const AT_FAULT = ['customer', 'business', 'rider', 'kiosk', 'nobody'] as const;
export type AtFault = (typeof AT_FAULT)[number];

/** What somebody can ask KIOSK to look at again: a dispute, limits on an account, or a suspension. */
export const APPEALS = ['dispute', 'limits', 'suspension'] as const;
export type AppealAbout = (typeof APPEALS)[number];

/** Everything written to an order's record. Rows are only ever added, and the database writes the first two itself. */
export const ORDER_EVENTS = {
  status: 'Moved to a step',
  payment: 'Payment',
  arrived: 'Rider reached the shop',
  collected: 'Rider’s position when collecting',
  pin_right: 'Customer’s PIN was right',
  pin_wrong: 'A wrong PIN was tried',
  photo: 'Photo taken instead of a PIN',
  handed_over: 'Position when finishing',
  not_delivered: 'Couldn’t be handed over',
  item_missing: 'Shop said something is missing',
  item_answer: 'Customer decided about it',
} as const;
export type OrderEventKind = keyof typeof ORDER_EVENTS;
export const ORDER_EVENT_KEYS = Object.keys(ORDER_EVENTS) as [OrderEventKind, ...OrderEventKind[]];
/** What became of something the shop didn't have. */
export const SHORTAGE_STATUSES = ['asked', 'left_out', 'swapped', 'cancelled', 'withdrawn'] as const;
export type ShortageStatus = (typeof SHORTAGE_STATUSES)[number];

export const ACTORS = ['customer', 'business', 'rider', 'staff', 'system'] as const;
export type Actor = (typeof ACTORS)[number];

/** About a rider's position. Kept with the other signs in `risk_events`. */
export const GPS_RISKS = ['gps_fake', 'gps_jump', 'far_pickup', 'far_finish'] as const;

export const RISK_SUBJECTS = ['customer', 'business', 'rider', 'staff'] as const;
export type RiskSubject = (typeof RISK_SUBJECTS)[number];

interface RiskRule {
  about: RiskSubject;
  label: string;
  /** What is counted. */
  counts: string;
  /** Why it can be perfectly fine. Always shown beside the sign. */
  innocent: string;
  /** Counted over this many days. */
  days: number;
  /** Noticed from this many. */
  from: number;
  /** What it adds to the score at that number. Twice as many counts double, and never more. */
  points: number;
}
/**
 * What the program looks for. Staff can change the numbers, or switch a rule off, in Settings. A rule only ever adds to
 * a score that a person reads: none of them stops, charges or closes anything by itself.
 */
export const RISK_RULES = {
  many_orders: {
    about: 'customer',
    label: 'Many orders in a day',
    counts: 'orders placed',
    innocent: 'An office lunch, a funeral, or somebody who shops for a whole building.',
    days: 1,
    from: 10,
    points: 20,
  },
  cancels: {
    about: 'customer',
    label: 'Cancels often',
    counts: 'orders they cancelled',
    innocent: 'Shops that answer slowly, or a wrong address noticed late.',
    days: 30,
    from: 5,
    points: 25,
  },
  refund_asks: {
    about: 'customer',
    label: 'Asks for money back often',
    counts: 'refunds asked for on delivered orders',
    innocent: 'One bad shop they keep using, or a rider who drops things.',
    days: 30,
    from: 3,
    points: 30,
  },
  refused_cash: {
    about: 'customer',
    label: 'Cash deliveries that failed',
    counts: 'cash orders not answered, refused or not paid',
    innocent: 'A phone that was off, or a guard who turned the rider away.',
    days: 30,
    from: 3,
    points: 30,
  },
  failed_payments: {
    about: 'customer',
    label: 'Many failed payments',
    counts: 'payments that failed',
    innocent: 'Too little money on M-Pesa, or a weak network.',
    days: 1,
    from: 6,
    points: 20,
  },
  disputes_lost: {
    about: 'customer',
    label: 'Claims that weren’t agreed with',
    counts: 'disputes KIOSK decided against them',
    innocent: 'An honest mistake about what was ordered.',
    days: 90,
    from: 2,
    points: 35,
  },
  shared_phone: {
    about: 'customer',
    label: 'Many accounts on one phone',
    counts: 'numbers signed in on a phone they use',
    innocent: 'A family phone, a phone shop, or an agent helping people sign up.',
    days: 90,
    from: 4,
    points: 25,
  },
  same_door: {
    about: 'customer',
    label: 'Failed or refunded orders with other accounts on the same phone',
    counts: 'such orders by the accounts together',
    innocent: 'A family that had one bad week with one shop.',
    days: 30,
    from: 4,
    points: 35,
  },
  own_shop: {
    about: 'customer',
    label: 'Orders from their own shop, or carried by themselves',
    counts: 'delivered orders',
    innocent: 'Staff may buy where they work.',
    days: 30,
    from: 5,
    points: 25,
  },
  turned_away: {
    about: 'business',
    label: 'Turns many orders away',
    counts: 'orders refused, cancelled or never answered',
    innocent: 'A busy week, a sick shopkeeper, or stock that ran out.',
    days: 30,
    from: 8,
    points: 25,
  },
  price_jumps: {
    about: 'business',
    label: 'Prices raised by half or more',
    counts: 'such changes',
    innocent: 'A typing mistake put right, or a bigger pack under the same name.',
    days: 7,
    from: 5,
    points: 20,
  },
  complaints: {
    about: 'business',
    label: 'Refunds asked for on its orders',
    counts: 'refunds customers asked for',
    innocent: 'One customer who complains about everything, or a careless rider.',
    days: 30,
    from: 5,
    points: 25,
  },
  shop_at_fault: {
    about: 'business',
    label: 'Found at fault in disputes',
    counts: 'disputes',
    innocent: 'A new shop still learning.',
    days: 90,
    from: 3,
    points: 35,
  },
  failed_drops: {
    about: 'rider',
    label: 'Many deliveries that failed',
    counts: 'failed deliveries',
    innocent: 'An area where people are hard to find.',
    days: 30,
    from: 5,
    points: 25,
  },
  gps_jumps: {
    about: 'rider',
    label: 'Position jumped impossibly far',
    counts: 'jumps',
    innocent: 'Phones lose GPS between tall buildings and indoors.',
    days: 7,
    from: 3,
    points: 25,
  },
  fake_gps: {
    about: 'rider',
    label: 'Phone sent made-up positions',
    counts: 'times',
    innocent: 'A setting for developers left on, or an app that came with a second-hand phone.',
    days: 7,
    from: 2,
    points: 35,
  },
  far_finishes: {
    about: 'rider',
    label: 'Finished far from the address',
    counts: 'deliveries',
    innocent: 'The customer met them on the road, or the address pin was wrong.',
    days: 30,
    from: 3,
    points: 35,
  },
  no_pin: {
    about: 'rider',
    label: 'Often finishes with a photo instead of the PIN',
    counts: 'deliveries',
    innocent: 'Customers whose phones are off, or who sent somebody else down.',
    days: 30,
    from: 10,
    points: 15,
  },
  said_missing: {
    about: 'rider',
    label: 'Customers say orders never arrived',
    counts: 'such disputes',
    innocent: 'Somebody else in the house took it in.',
    days: 30,
    from: 2,
    points: 35,
  },
  same_three: {
    about: 'rider',
    label: 'Same shop, same customer, same rider',
    counts: 'deliveries',
    innocent: 'A regular customer near a rider who waits by the shop.',
    days: 30,
    from: 8,
    points: 25,
  },
  refused_actions: {
    about: 'staff',
    label: 'Tried things their role doesn’t allow',
    counts: 'refused actions',
    innocent: 'Somebody new who is finding their way round.',
    days: 7,
    from: 5,
    points: 25,
  },
  refunds_to_one: {
    about: 'staff',
    label: 'Several refunds to one customer',
    counts: 'refunds they approved for the same person',
    innocent: 'One bad week with one shop.',
    days: 30,
    from: 3,
    points: 35,
  },
  same_two: {
    about: 'staff',
    label: 'The same two people ask for and approve refunds',
    counts: 'refunds by the pair',
    innocent: 'A small team with one person on each shift.',
    days: 30,
    from: 10,
    points: 20,
  },
  private_details: {
    about: 'staff',
    label: 'Opened many people’s private details',
    counts: 'looks',
    innocent: 'A busy day on the phones, or checking many registrations.',
    days: 1,
    from: 30,
    points: 30,
  },
} as const satisfies Record<string, RiskRule>;
export type RiskRuleKey = keyof typeof RISK_RULES;
export const RISK_RULE_KEYS = Object.keys(RISK_RULES) as [RiskRuleKey, ...RiskRuleKey[]];
