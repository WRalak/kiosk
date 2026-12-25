import {
  ADMIN_ROLE_LABELS,
  CATEGORIES,
  CUSTOM_ROLE,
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
/** `2026-12-06` → `6 Dec` */
export const shortDay = (day: string) => dayMonth(fromLocal(day));
/** yyyy-mm-dd there, for date fields. */
export const isoDay = (at: Date = new Date()) => localTime(at).toISOString().slice(0, 10);
export const ago = (at: string, now = Date.now()) => {
  const m = Math.max(0, Math.round((now - Date.parse(at)) / 60_000));
  if (m < 60) return `${m} min`;
  return m < 48 * 60 ? `${Math.round(m / 60)} h` : `${Math.round(m / 1440)} days`;
};
/** `ago` for a moment in the past, in a sentence of its own. */
export const past = (at: string, now = Date.now()) => {
  const n = ago(at, now);
  return n === '0 min' ? 'just now' : `${n} ago`;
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
  accepted: 'green',
  revoked: 'grey',
  denied: 'red',
  spent: 'red',
  refused: 'red',
};
export const tone = (status: string): Tone => TONES[status] ?? 'grey';
/** For old entries, where only the key was kept. A role someone made has its name on Roles and permissions. */
export const roleLabel = (role: string | null) =>
  role ? (ADMIN_ROLE_LABELS[role as AdminRole] ?? words(role.replace(CUSTOM_ROLE, ''))) : '—';

export const SECTIONS: Record<AdminSection, { label: string; path: string }> = {
  overview: { label: 'Overview', path: '/' },
  customers: { label: 'Customers', path: '/customers' },
  businesses: { label: 'Businesses', path: '/businesses' },
  approvals: { label: 'Verification', path: '/approvals' },
  riders: { label: 'Riders', path: '/riders' },
  zones: { label: 'Delivery zones', path: '/zones' },
  categories: { label: 'Categories', path: '/categories' },
  products: { label: 'Products', path: '/products' },
  promotions: { label: 'Promotions', path: '/promotions' },
  orders: { label: 'All orders', path: '/orders' },
  finance: { label: 'Profit and loss', path: '/finance' },
  payouts: { label: 'All payouts', path: '/payouts' },
  transactions: { label: 'Transactions', path: '/transactions' },
  refunds: { label: 'Refunds', path: '/refunds' },
  support: { label: 'Support tickets', path: '/support' },
  disputes: { label: 'Disputes', path: '/disputes' },
  safety: { label: 'Investigations', path: '/safety' },
  compliance: { label: 'Expiring documents', path: '/compliance' },
  growth: { label: 'Growth', path: '/growth' },
  reports: { label: 'Export reports', path: '/reports' },
  settings: { label: 'Platform settings', path: '/settings' },
  messaging: { label: 'Messages', path: '/messages' },
  health: { label: 'System health', path: '/health' },
  audit: { label: 'Audit logs', path: '/audit' },
  privacy: { label: 'Privacy requests', path: '/privacy-requests' },
  admins: { label: 'Administrators', path: '/team/people' },
  roles: { label: 'Roles and permissions', path: '/team/roles' },
};
/** A page of the menu. `null` is for everybody. */
export interface Tab {
  label: string;
  path: string;
  section: AdminSection | null;
}
/** One line of the menu, and the pages behind it, which are shown as tabs. */
export interface Item extends Tab {
  more?: Tab[];
}
const tab = (section: AdminSection): Tab => ({ ...SECTIONS[section], section });
const page = (label: string, path: string, section: AdminSection | null, more?: Tab[]): Item => ({
  label,
  path,
  section,
  ...(more && { more }),
});
/** The menu, in order. `key` follows G on the keyboard. */
export const MENU: { name: string; key: string; items: Item[] }[] = [
  {
    name: 'Overview',
    key: 'o',
    items: [{ ...tab('overview'), more: [page('Against other days', '/pulse', 'overview')] }],
  },
  {
    name: 'Live operations',
    key: 'l',
    items: [
      page('Live command centre', '/live', 'orders'),
      page('Live deliveries', '/live/deliveries', 'orders'),
      page('Live riders map', '/live/riders', 'riders'),
      page('Active orders', '/live/orders', 'orders'),
      page('Operational alerts', '/alerts', 'overview'),
    ],
  },
  {
    name: 'Marketplace',
    key: 'm',
    items: [
      { ...tab('customers'), more: [page('Find anyone', '/search', null)] },
      { ...tab('businesses'), more: [tab('approvals'), tab('compliance')] },
      { ...tab('riders'), more: [page('Applications', '/riders/applications', 'riders')] },
      tab('categories'),
      tab('products'),
    ],
  },
  {
    name: 'Orders',
    key: 'r',
    items: [
      { ...tab('orders'), more: [page('Where orders wait', '/orders/flow', 'orders')] },
      page('Pending', '/orders?view=pending', 'orders'),
      page('In progress', '/orders?view=progress', 'orders'),
      page('Completed', '/orders?view=completed', 'orders'),
      page('Cancelled', '/orders?view=cancelled', 'orders'),
      tab('disputes'),
    ],
  },
  {
    name: 'Finance',
    key: 'f',
    items: [
      page('Financial overview', '/finance/overview', 'finance', [tab('finance')]),
      tab('transactions'),
      page('M-Pesa', '/transactions?view=mpesa', 'transactions'),
      page('Commissions', '/finance/ledger?account=commission_revenue', 'finance'),
      page('Merchant settlements', '/payouts?view=business', 'payouts', [tab('payouts')]),
      page('Rider payouts', '/payouts?view=rider', 'payouts'),
      tab('refunds'),
      page('Financial ledger', '/finance/ledger', 'finance'),
    ],
  },
  {
    name: 'Support and safety',
    key: 's',
    items: [
      { ...tab('support'), more: [page('Response times', '/support/times', 'support')] },
      page('Complaints', '/safety?view=complaints', 'safety'),
      page('Reports', '/products?view=flagged', 'products'),
      { ...tab('safety'), more: [page('Shared details', '/safety/shared', 'safety')] },
      tab('messaging'),
    ],
  },
  {
    name: 'Analytics',
    key: 'a',
    items: [
      page('Sales', '/analytics/sales', 'growth', [tab('growth'), tab('reports')]),
      page('Customers', '/analytics/customers', 'customers'),
      page('Businesses', '/analytics/businesses', 'businesses'),
      page('Riders', '/analytics/riders', 'riders'),
      page('Geographic performance', '/analytics/places', 'growth'),
    ],
  },
  {
    name: 'Configuration',
    key: 'c',
    items: [
      page('Countries', '/settings/countries', 'settings'),
      tab('zones'),
      page('Delivery pricing', '/settings/prices/delivery', 'settings'),
      page('Commissions', '/settings/commission', 'settings'),
      tab('promotions'),
      tab('settings'),
    ],
  },
  {
    name: 'System',
    key: 'y',
    items: [
      { ...tab('health'), more: [page('Database and jobs', '/health/system', 'health')] },
      page('Security', '/security', 'audit', [tab('privacy')]),
    ],
  },
  {
    name: 'Administration',
    key: 'd',
    items: [
      page('Admin overview', '/team', 'admins'),
      tab('admins'),
      page('Invitations', '/team/invitations', 'admins'),
      tab('roles'),
      page('Active sessions', '/team/sessions', 'admins'),
      page('Login history', '/team/sign-ins', 'admins'),
      { ...tab('audit'), more: [page('Staff activity', '/audit/activity', 'audit')] },
      page('Pending approvals', '/requests', null),
    ],
  },
];
export const mayOpen = (t: Tab, sections: readonly AdminSection[]) =>
  !t.section || sections.includes(t.section);
/** The menu for one person. A line whose own page is closed to them opens the first page behind it instead. */
export const menuFor = (sections: readonly AdminSection[]) =>
  MENU.flatMap((g) => {
    const items = g.items.flatMap((item): Item[] => {
      const [first, ...more] = [item, ...(item.more ?? [])].filter((t) => mayOpen(t, sections));
      return first ? [{ label: first.label, path: first.path, section: first.section, more }] : [];
    });
    // Pending approvals alone are the button at the top of every page, and not a part of the menu.
    return items.some((i) => i.path !== '/requests') ? [{ ...g, items }] : [];
  });
/** The line and page an address belongs to. The closest match wins, so /finance/ledger isn't /finance. */
export function whereIs(menu: ReturnType<typeof menuFor>, path: string, query = new URLSearchParams()) {
  const all = menu.flatMap((group) =>
    group.items.flatMap((item) => [item, ...(item.more ?? [])].map((t) => ({ group, item, tab: t }))),
  );
  const holds = ({ tab: t }: (typeof all)[number]) => {
    const [at, asks] = t.path.split('?') as [string, string?];
    if (asks) return path === at && [...new URLSearchParams(asks)].every(([k, v]) => query.get(k) === v);
    return at === '/' ? path === '/' : path === at || path.startsWith(`${at}/`);
  };
  return all.filter(holds).sort((a, b) => b.tab.path.length - a.tab.path.length)[0] ?? null;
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
    refund: `/refunds?q=${id}`,
    payout: `/payouts?q=${id}`,
    product: `/products?q=${id}`,
    privacy: '/privacy-requests',
    role: '/team/roles',
    // An invitation has only an email until it is accepted.
    staff: id.includes('@')
      ? `/team/invitations?view=every&q=${encodeURIComponent(id)}`
      : `/team/people/${id}`,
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
