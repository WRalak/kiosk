import { RISK_RULE_KEYS, RISK_RULES } from '@kiosk/shared-types';
import type { ConfigKey } from '@kiosk/validation';

/** Plain names for the fields of a rate or rule. Anything missing falls back to its key. */
export const FIELD: Record<string, string> = {
  mode: 'How delivery is priced',
  bands: 'Bands',
  upToKm: 'Up to (km)',
  fee: 'Fee (KSh)',
  perKmBeyond: 'Each km past the last band (KSh)',
  maxKm: 'Furthest delivery (km)',
  minimumFee: 'Smallest fee (KSh)',
  zoneExtra: 'Extra for an estate (KSh)',
  surge: 'Surge pricing',
  on: 'Switched on',
  percent: 'Percent added',
  maxPercent: 'Most that can be added (%)',
  freeOver: 'Free delivery from this item total (KSh, 0 = off)',
  upTo: 'Item total up to (KSh, empty = no limit)',
  waived: 'Waive the fee for everyone',
  zoneFees: 'Fee from an estate, used when pricing by estate (KSh)',
  firstDrop: 'First delivery of a trip',
  minimum: 'Never less than (KSh)',
  pay: 'Rider earns (KSh)',
  extraDrop: 'Each extra delivery on the same trip',
  base: 'For each extra delivery (KSh)',
  perKm: 'Each km after that (KSh)',
  includedItems: 'Items included',
  perExtraItem: 'Each item after that (KSh)',
  maxForItems: 'Most added for items (KSh)',
  failedDrop: 'Failed delivery (KSh)',
  includedKm: 'Kilometres included',
  zoneBonus: 'Bonus for an estate (KSh)',
  peak: 'Peak times',
  from: 'From (24-hour)',
  to: 'To (24-hour)',
  bonusPerDrop: 'Bonus per delivery (KSh)',
  cancelled: 'Cancelled after the rider accepted (KSh)',
  freeWaitMinutes: 'Free waiting time (minutes)',
  perWaitMinute: 'Each waiting minute after that (KSh)',
  dailyBonus: 'Daily bonus',
  drops: 'Deliveries in a day (0 = off)',
  amount: 'Amount (KSh)',
  cashLimit: 'Most cash a rider may hold (KSh, 0 = no limit)',
  methods: 'Ways to pay in the app',
  providerPercent: 'What each payment provider charges (%)',
  cashOnDelivery: 'Allow cash on delivery',
  cashMaxOrder: 'Largest cash order (KSh, 0 = no limit)',
  cashBlockAfterFails: 'Failed cash deliveries before paying in the app only (0 = off)',
  minimumOrder: 'Smallest order (KSh, 0 = none)',
  acceptMinutes: 'Cancel if the shop doesn’t answer in (minutes, 0 = never)',
  referrerReward: 'Reward for the person who invites (KSh)',
  friendReward: 'Reward for the friend (KSh)',
  maxPerMonth: 'Most rewards per person a month',
  shillingsPerPoint: 'Shillings of items per point',
  pointValue: 'What a point is worth (KSh)',
  minimumRedeem: 'Fewest points to redeem',
  expiryDays: 'Days before points expire',
  maxDaysLong: 'Longest promotion (days)',
  windowDays: 'Days to ask for a refund',
  serviceFeeRefundable: 'Refunds can include the service fee',
  businessDay: 'Day businesses are paid',
  businessTime: 'Time business payouts are prepared',
  riderTime: 'Time rider payouts are prepared',
  minimumPayout: 'Smallest payout (KSh)',
  automatic: 'Prepare payouts on schedule',
  twoPeople: 'One person prepares, another approves',
  collectionPercent: 'What Safaricom charges to collect a payment (%)',
  payoutFee: 'What Safaricom charges per payout (KSh)',
  deliveriesPerPayout: 'Deliveries in a usual rider payout',
  operatingPerDelivery: 'Other cost of each delivery (KSh)',
  operatingPerKm: 'Other cost of each km (KSh)',
  minimumMargin: 'Least KIOSK must make on a delivery (KSh)',
  subsidy: 'Promotional delivery subsidy',
  budget: 'Budget (KSh)',
  period: 'Budget starts again',
  maxPerOrder: 'Most on one order (KSh)',
  perDay: 'Price per day (KSh)',
  featured_store: 'Featured store',
  search: 'Sponsored search',
  featured_product: 'Featured product',
  home_banner: 'Home banner',
  category: 'Category promotion',
  free: 'Free',
  growth: 'Growth',
  pro: 'Business Pro',
  enterprise: 'Enterprise',
  name: 'Name',
  price: 'Price a month (KSh, empty = agreed)',
  benefits: 'What it includes',
  refundOver: 'Refunds and credit over this need a second person (KSh)',
  correctionOver: 'Ledger corrections over this need a second person (KSh, 0 = all)',
  pricing: 'Publishing prices and rates needs a second person',
  staff: 'Changing roles needs a second person',
  messageOver: 'Messages to more people than this need a second person',
  expireHours: 'A request runs out after (hours)',
  cash: 'The recipient may pay cash at the door (never for a gift)',
  codeAfterPeople: 'Ask the buyer for a code after this many different people in 24 hours',
  codeOver: 'Ask for a code over this total to someone new (KSh)',
  codeAfterFails: 'Ask for a code after this many failed deliveries in 30 days',
  maxPeople: 'Most different people one buyer can order for in 24 hours',
  ordering: 'People can place orders',
  orderingNote: 'What customers read while ordering is off',
  businessApplications: 'Businesses can apply',
  riderApplications: 'Riders can apply',
  closingSoonMinutes: 'Show “Closing soon” this many minutes before closing',
  scheduledOrders: 'Let shops take orders for later',
  maxExtraHours: 'Longest a shop can open outside its hours (hours)',
  longPauseDays: 'Show staff a shop paused for longer than (days)',
  missedOrders: 'Show staff an open shop that left this many orders unanswered in 24 hours',
  promotionsPerWeek: 'Most promotions one person gets in 7 days (0 = none)',
  quietFrom: 'Quiet from',
  quietTo: 'Quiet until',
  minimumAge: 'Youngest age that may buy',
  licences: 'Licences a shop must hold, by name',
  places: 'Where it may be sold, and when it may be handed over',
  region: 'Region',
  except: 'Neighbourhoods in it where it may not be sold',
  hours: 'Hours',
  days: 'Days',
  terms: 'Terms that customers and shops agree to',
  legal: 'Who checked the law',
  source: 'Laws and local rules that were read',
  checkedBy: 'Checked by (name and qualification)',
  checkedOn: 'Checked on',
  reviewBy: 'Check again by. Sales stop after this day',
  disputeDays: 'Days to dispute an order after it ends',
  appealDays: 'Days to appeal a decision',
  refundLimits: 'Most one person may approve, by role (KSh). Super admins have no limit',
  operations: 'Operations manager',
  finance: 'Finance',
  others: 'Every other role',
  look: 'Ask staff to look from this score (out of 100)',
  high: 'Call it high from this score. It always takes two kinds of sign',
  rules: 'Signs',
  points: 'Points it adds. Twice as many count double, and never more',
  ...Object.fromEntries(
    RISK_RULE_KEYS.map((k) => [
      k,
      `${RISK_RULES[k].label} (${RISK_RULES[k].counts} in ${RISK_RULES[k].days === 1 ? 'a day' : `${RISK_RULES[k].days} days`})`,
    ]),
  ),
};
/** Where the same word means something else. */
export const fieldName = (path: string, name: string): string | undefined =>
  name === 'from' && path.startsWith('risk.') ? 'Noticed from this many' : FIELD[name];
export const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const ABOUT: Partial<Record<ConfigKey, string>> = {
  delivery: 'What customers pay for delivery. Riders’ pay is set separately.',
  serviceFee: 'Added to each order and shown before checkout.',
  riderPay: 'What riders earn. It doesn’t depend on the fee the customer paid.',
  checkout: 'Payment methods and order limits.',
  referral: 'Paid once the friend’s first order is delivered.',
  loyalty: 'Points turn into KIOSK credit, never cash.',
  promotions: 'Limits for codes made by KIOSK and by businesses.',
  refunds: 'When customers can ask for money back.',
  settlements: 'When payouts are prepared. A person always approves before money moves.',
  deliveryMargin:
    'A delivery that makes less than the minimum is refused, unless this budget covers the difference.',
  costs: 'From your own Safaricom tariff and running costs. Used to work out what each delivery makes.',
  ads: 'Keep this off until adverts are ready to sell.',
  languages: 'Languages people can choose. Each country has its own list.',
  approvals: 'What one person can’t do alone. Deleting an account and handing over data always need two.',
  features: 'Turn ordering or applications off in an emergency. Orders already placed carry on.',
  messaging: 'How often and when people can be written to. Outage notices ignore both.',
  recipients:
    'Orders that one person pays for and another receives. Unusual ones need a code from the buyer’s own phone.',
  opening:
    'Rules for every shop here. Each shop sets its own hours, and orders outside them are refused by the server.',
  restricted:
    'Off until somebody qualified has checked the law here. Then only licensed shops can sell, in these places and hours, to people who show ID.',
  risk: 'What the program counts to help staff find trouble. A score only ever asks a person to look: it never stops, charges or closes anything.',
  subscriptions: 'Keep this off until the benefits listed in each plan are ready.',
};
/** The empty row for each list, so a new one has the right shape. */
export const NEW_ROW: Record<string, unknown> = {
  'delivery.bands': { upToKm: 10, fee: 0 },
  'serviceFee.bands': { upTo: null, fee: 0 },
  'riderPay.firstDrop.bands': { upToKm: 10, pay: 0 },
  'restricted.places': { region: '', except: [], hours: [{ days: [], from: '', to: '' }] },
  'restricted.places.hours': { days: [], from: '', to: '' },
  'riderPay.peak': { from: '17:00', to: '20:00', bonusPerDrop: 0 },
};
/** Fields that may be left empty. */
export const EMPTY_OK = new Set(['upTo', 'price']);
/** Settings that hold an amount for some estates. */
export const BY_ESTATE = new Set(['zoneFees', 'zoneExtra', 'zoneBonus']);

const flat = (value: unknown, path: string[] = []): [string, string][] => {
  // A plain list reads as one thing: "Days: Monday, Tuesday".
  if (Array.isArray(value) && value.every((v) => v === null || typeof v !== 'object')) {
    const shown = path.at(-1) === FIELD.days ? value.map((d) => DAYS[Number(d)]) : value;
    return value.length ? [[path.join(' › '), shown.join(', ')]] : [];
  }
  if (value !== null && typeof value === 'object')
    return Object.entries(value).flatMap(([k, v]) =>
      flat(v, [
        ...path,
        Array.isArray(value) ? `${Number(k) + 1}` : (FIELD[k]?.replace(/ \(.*\)$/, '') ?? k),
      ]),
    );
  const text = value === true ? 'on' : value === false ? 'off' : value === null ? 'none' : String(value);
  return [[path.join(' › '), text]];
};
/** What is different between two versions, in words. */
export function changes(before: unknown, after: unknown): string[] {
  const [a, b] = [new Map(flat(before)), new Map(flat(after))];
  return [...new Set([...a.keys(), ...b.keys()])].flatMap((k) =>
    a.get(k) === b.get(k) ? [] : [`${k}: ${a.get(k) ?? 'not set'} → ${b.get(k) ?? 'removed'}`],
  );
}
