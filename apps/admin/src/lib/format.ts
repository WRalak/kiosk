import {
  ADMIN_ROLE_LABELS,
  CATEGORIES,
  here,
  PAYMENT_LABELS,
  type AdminRole,
  type AdminSection,
  type Category,
  type OrderStatus,
  type PaymentMethod,
} from '@kiosk/shared-types';
import { formatMoney, localTime } from '@kiosk/utilities';

export type Tone = 'green' | 'yellow' | 'orange' | 'red' | 'navy' | 'grey';
/** On the clock of the country being looked at. */
const fmt = (options: Intl.DateTimeFormatOptions) => {
  const f = new Intl.DateTimeFormat('en-KE', { timeZone: 'UTC', ...options });
  return (at: string | Date) => f.format(localTime(at));
};
export const time = fmt({ hour: '2-digit', minute: '2-digit', hour12: false });
export const date = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const dayMonth = fmt({ day: 'numeric', month: 'short' });
export const month = fmt({ month: 'short', year: 'numeric' });
export const weekday = fmt({ weekday: 'long', day: 'numeric', month: 'short' });
/** The time for today, the date and time for anything else. */
export const when = (at: string, now = new Date()) =>
  dayMonth(at) === dayMonth(now) && date(at) === date(now) ? time(at) : `${dayMonth(at)}, ${time(at)}`;
/** `2026-11-30 to 2026-12-06` → `30 Nov – 6 Dec`; anything else is left alone. */
export const period = (label: string) =>
  /^\d{4}-\d\d-\d\d( to \d{4}-\d\d-\d\d)?$/.test(label)
    ? label
        .split(' to ')
        .map((d) => dayMonth(`${d}T12:00:00Z`))
        .join(' – ')
    : label;
/** yyyy-mm-dd there, for date fields. */
export const isoDay = (at: Date = new Date()) => localTime(at).toISOString().slice(0, 10);
export const ago = (at: string, now = Date.now()) => {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (m < 60) return `${m} min`;
  return m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
};

/**
 * "Fee (KSh)" in the money of the country being looked at. Amounts are typed as whole numbers of its smallest coin, so
 * where cents count the label says so.
 */
export const inMoney = (label: string) => {
  const { label: name, minor } = here().currency;
  return label.replace(/KSh/g, minor === 1 ? name : `hundredths of ${name}`);
};
export const ksh = (n: number) => (n < 0 ? `−${formatMoney(-n)}` : formatMoney(n));
export const whole = (n: number) => n.toLocaleString('en-KE');
/** The change against an earlier figure; null when there is nothing to compare with. */
export const change = (now: number, before: number) =>
  before > 0 ? `${now >= before ? '+' : '−'}${Math.round((Math.abs(now - before) / before) * 100)}%` : null;
export const count = (n: number, one: string, many = `${one}s`) => `${whole(n)} ${n === 1 ? one : many}`;
export const share = (part: number, of: number) => (of > 0 ? `${((part / of) * 100).toFixed(1)}%` : '–');

export const categoryLabel = (key: Category) => CATEGORIES.find((c) => c.key === key)?.label ?? key;
/** `business_payable` → `Business payable` */
export const words = (key: string) => {
  const text = key.replace(/[_.]/g, ' ');
  return text === 'mpesa' ? 'M-Pesa' : text.charAt(0).toUpperCase() + text.slice(1);
};
/** How a delivery was paid for is worth knowing, not a problem to fix. */
export const flagTone = (flag: string) =>
  ['rider_pay_over_fee', 'delivery_subsidised'].includes(flag) ? ('orange' as const) : ('red' as const);
export const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join('');

export const ORDER: Record<OrderStatus, [string, Tone]> = {
  pending: ['New', 'yellow'],
  accepted: ['Accepted', 'navy'],
  preparing: ['Preparing', 'navy'],
  ready: ['Ready', 'navy'],
  rider_assigned: ['Rider found', 'orange'],
  picked_up: ['Picked up', 'orange'],
  on_the_way: ['On the way', 'orange'],
  delivered: ['Delivered', 'green'],
  cancelled: ['Cancelled', 'red'],
  rejected: ['Rejected', 'red'],
};
export function payment(method: string, status: string): [string, Tone] {
  if (status === 'refunded') return ['Refunded', 'grey'];
  if (method === 'cash') return status === 'paid' ? ['Cash paid', 'green'] : ['Cash', 'grey'];
  const by = PAYMENT_LABELS[method as PaymentMethod] ?? words(method);
  if (status === 'paid') return [`${by} paid`, 'green'];
  if (status === 'failed') return [`${by} failed`, 'red'];
  return status === 'processing' ? [`${by} pending`, 'orange'] : ['Not paid', 'grey'];
}
const TONES: Record<string, Tone> = {
  active: 'green',
  approved: 'green',
  paid: 'green',
  confirmed: 'green',
  running: 'green',
  verified: 'green',
  resolved: 'green',
  ok: 'green',
  online: 'green',
  in_force: 'green',
  waiting: 'yellow',
  pending: 'yellow',
  review: 'yellow',
  requested: 'yellow',
  scheduled: 'navy',
  open: 'orange',
  on_delivery: 'orange',
  sending: 'orange',
  nearly_spent: 'orange',
  due: 'orange',
  missing: 'orange',
  unknown: 'red',
  unmatched: 'red',
  failed: 'red',
  expired: 'red',
  suspended: 'red',
  denied: 'red',
  spent: 'red',
  refused: 'red',
};
export const tone = (status: string): Tone => TONES[status] ?? 'grey';
export const roleLabel = (role: string | null) =>
  role ? (ADMIN_ROLE_LABELS[role as AdminRole] ?? words(role)) : '—';

export const SECTIONS: Record<AdminSection, { label: string; path: string }> = {
  overview: { label: 'Overview', path: '/' },
  orders: { label: 'Orders', path: '/orders' },
  zones: { label: 'Delivery zones', path: '/zones' },
  businesses: { label: 'Businesses', path: '/businesses' },
  approvals: { label: 'Business approvals', path: '/approvals' },
  riders: { label: 'Riders', path: '/riders' },
  customers: { label: 'Customers', path: '/customers' },
  categories: { label: 'Categories', path: '/categories' },
  products: { label: 'Products', path: '/products' },
  promotions: { label: 'Promotions', path: '/promotions' },
  finance: { label: 'Finance', path: '/finance' },
  payouts: { label: 'Payouts', path: '/payouts' },
  transactions: { label: 'Payment reconciliation', path: '/transactions' },
  refunds: { label: 'Refunds', path: '/refunds' },
  disputes: { label: 'Disputes', path: '/disputes' },
  support: { label: 'Support', path: '/support' },
  compliance: { label: 'Compliance', path: '/compliance' },
  reports: { label: 'Reports', path: '/reports' },
  health: { label: 'System health', path: '/health' },
  settings: { label: 'Settings', path: '/settings' },
};
export const GROUPS: [string, AdminSection[]][] = [
  ['Operations', ['overview', 'orders', 'zones']],
  ['Marketplace', ['businesses', 'approvals', 'riders', 'customers', 'categories', 'products', 'promotions']],
  ['Money', ['finance', 'payouts', 'transactions', 'refunds']],
  ['Trust and support', ['disputes', 'support', 'compliance']],
  ['Insights', ['reports', 'health', 'settings']],
];
/** Cleans what a page address may carry into the list's query. */
export function listQuery(params: Record<string, string | string[] | undefined>, view = 'all') {
  const one = (k: string) => {
    const v = params[k];
    return (Array.isArray(v) ? v[0] : v) ?? '';
  };
  const page = Number(one('page'));
  return {
    q: one('q').slice(0, 80),
    view: /^\w{1,30}$/.test(one('view')) ? one('view') : view,
    page: Number.isInteger(page) && page > 0 && page <= 10_000 ? page : 1,
  };
}
export const search = (values: Record<string, string | number | undefined | null>) => {
  const s = new URLSearchParams(
    Object.entries(values).flatMap(([k, v]) =>
      v === '' || v === undefined || v === null ? [] : [[k, String(v)]],
    ),
  ).toString();
  return s ? `?${s}` : '';
};
