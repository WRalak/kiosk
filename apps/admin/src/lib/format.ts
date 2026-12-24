import {
  ADMIN_ROLE_LABELS,
  CATEGORIES,
  here,
  PAYMENT_LABELS,
  type AdminRole,
  type AdminSection,
  type Category,
  type OrderStatus,
  type Priority,
  type Subject,
  type PaymentMethod,
} from '@kiosk/shared-types';
import { formatMoney, fromLocal, localTime } from '@kiosk/utilities';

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
  sent: 'green',
  done: 'green',
  closed: 'green',
  rewarded: 'green',
  investigating: 'navy',
  escalated: 'red',
  urgent: 'red',
  high: 'orange',
  ready: 'navy',
  restricted: 'red',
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
  overview: { label: 'Pulse', path: '/' },
  customers: { label: 'Customers', path: '/customers' },
  businesses: { label: 'Directory', path: '/businesses' },
  approvals: { label: 'Verification', path: '/approvals' },
  riders: { label: 'Riders', path: '/riders' },
  zones: { label: 'Zones', path: '/zones' },
  categories: { label: 'Categories', path: '/categories' },
  products: { label: 'Products', path: '/products' },
  promotions: { label: 'Promotions', path: '/promotions' },
  orders: { label: 'Orders', path: '/orders' },
  finance: { label: 'Finance', path: '/finance' },
  payouts: { label: 'Settlements and payouts', path: '/payouts' },
  transactions: { label: 'Payments', path: '/transactions' },
  refunds: { label: 'Refunds', path: '/refunds' },
  support: { label: 'Tickets', path: '/support' },
  disputes: { label: 'Disputes', path: '/disputes' },
  safety: { label: 'Cases', path: '/safety' },
  compliance: { label: 'Expiring documents', path: '/compliance' },
  growth: { label: 'Growth', path: '/growth' },
  reports: { label: 'Reports', path: '/reports' },
  settings: { label: 'Rates and rules', path: '/settings' },
  messaging: { label: 'Messages', path: '/messages' },
  health: { label: 'Health', path: '/health' },
  audit: { label: 'Audit log', path: '/audit' },
  privacy: { label: 'Privacy requests', path: '/privacy-requests' },
};
/** What a tab opens: a section, or a page inside one. `null` is for everybody. */
export interface Tab {
  label: string;
  path: string;
  section: AdminSection | null;
}
const tab = (section: AdminSection): Tab => ({ ...SECTIONS[section], section });
const page = (label: string, path: string, section: AdminSection | null): Tab => ({ label, path, section });
/** The fourteen parts of the console, in the order of the menu. `key` follows G on the keyboard. */
export const SURFACES: { name: string; key: string; group: string; tabs: Tab[] }[] = [
  { name: 'Pulse', key: 'p', group: 'Now', tabs: [tab('overview')] },
  {
    name: 'Accounts',
    key: 'a',
    group: 'Now',
    tabs: [tab('customers'), page('Find anyone', '/search', null)],
  },
  { name: 'Businesses', key: 'b', group: 'Run', tabs: [tab('businesses'), tab('approvals')] },
  {
    name: 'Riders and delivery',
    key: 'r',
    group: 'Run',
    tabs: [
      tab('riders'),
      page('Verification', '/riders/applications', 'riders'),
      page('Live map', '/live', 'riders'),
      tab('zones'),
    ],
  },
  {
    name: 'Marketplace',
    key: 'k',
    group: 'Run',
    tabs: [tab('categories'), tab('products'), tab('promotions')],
  },
  {
    name: 'Orders',
    key: 'o',
    group: 'Run',
    tabs: [tab('orders'), page('Where orders wait', '/orders/flow', 'orders')],
  },
  {
    name: 'Money',
    key: 'm',
    group: 'Run',
    tabs: [
      tab('finance'),
      page('Ledger', '/finance/ledger', 'finance'),
      tab('transactions'),
      tab('payouts'),
      tab('refunds'),
    ],
  },
  {
    name: 'Support',
    key: 's',
    group: 'Run',
    tabs: [tab('support'), tab('disputes'), page('Response times', '/support/times', 'support')],
  },
  {
    name: 'Trust and safety',
    key: 't',
    group: 'Run',
    tabs: [tab('safety'), page('Shared details', '/safety/shared', 'safety'), tab('compliance')],
  },
  { name: 'Growth', key: 'g', group: 'Steer', tabs: [tab('growth'), tab('reports')] },
  {
    name: 'Configuration',
    key: 'c',
    group: 'Steer',
    tabs: [
      tab('settings'),
      page('Commission', '/settings/commission', 'settings'),
      page('Countries', '/settings/countries', 'settings'),
      page('Staff', '/settings/staff', 'settings'),
      page('Permissions', '/settings/permissions', 'settings'),
    ],
  },
  { name: 'Messaging', key: 'n', group: 'Steer', tabs: [tab('messaging')] },
  {
    name: 'System',
    key: 'y',
    group: 'Steer',
    tabs: [tab('health'), page('Database and jobs', '/health/system', 'health')],
  },
  {
    name: 'Audit and privacy',
    key: 'u',
    group: 'Steer',
    tabs: [tab('audit'), page('Staff activity', '/audit/activity', 'audit'), tab('privacy')],
  },
];
export const mayOpen = (t: Tab, sections: readonly AdminSection[]) =>
  !t.section || sections.includes(t.section);
const holds = (t: Tab, path: string) =>
  t.path === '/' ? path === '/' : path === t.path || path.startsWith(`${t.path}/`);
/** The surface and tab an address belongs to. The longest match wins, so /finance/ledger isn't /finance. */
export function whereIs(path: string) {
  const all = SURFACES.flatMap((s) => s.tabs.map((t) => ({ surface: s, tab: t })));
  return (
    all.filter((x) => holds(x.tab, path)).sort((a, b) => b.tab.path.length - a.tab.path.length)[0] ?? null
  );
}
/** Where a record of each kind is shown, for whoever may open it. */
export const recordPath = (kind: Subject, id: string): string | null => {
  const at: Partial<Record<Subject, string>> = {
    customer: `/customers/${id}`,
    business: `/businesses/${id}`,
    rider: `/riders/${id}`,
    order: `/orders/${id}`,
    ticket: `/support/${id}`,
    case: `/safety/${id}`,
    message: `/messages/${id}`,
    config: `/settings/prices/${id}`,
    payment: `/transactions?q=${id}`,
    refund: '/refunds',
    payout: '/payouts',
    product: `/products?q=${id}`,
    privacy: '/privacy-requests',
    role: '/settings/permissions',
    staff: '/settings/staff',
    ledger: '/finance/ledger',
  };
  return at[kind] ?? null;
};
export const PRIORITY: Record<Priority, Tone> = {
  urgent: 'red',
  high: 'orange',
  normal: 'grey',
  low: 'grey',
};
export const bytes = (n: number) =>
  n >= 1e9
    ? `${(n / 1e9).toFixed(1)} GB`
    : n >= 1e6
      ? `${(n / 1e6).toFixed(1)} MB`
      : `${Math.ceil(n / 1e3)} KB`;
export const minutes = (n: number | null) =>
  n === null
    ? '–'
    : n < 60
      ? `${Math.round(n)} min`
      : n < 2880
        ? `${(n / 60).toFixed(1)} h`
        : `${(n / 1440).toFixed(1)} days`;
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

/** The start of a day typed in a form, in this country, as the API's exact time. Nothing for anything else. */
export const fromDay = (day: string, later = 0) =>
  /^\d{4}-\d\d-\d\d$/.test(day) && !Number.isNaN(Date.parse(day))
    ? new Date(fromLocal(day).getTime() + later * 86_400_000).toISOString()
    : '';
