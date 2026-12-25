import type { AdminPower, AdminRole, AdminSection } from './constants';

/**
 * The dashboards. Each role opens one of them after signing in. A dashboard says what is worth showing; what a person
 * may see is decided by their permissions, on the server, one figure at a time.
 */
export const DASHBOARDS = [
  'platform',
  'operations',
  'finance',
  'business',
  'support',
  'riders',
  'marketing',
  'analytics',
  'viewer',
] as const;
export type Dashboard = (typeof DASHBOARDS)[number];

/** Which dashboard each of KIOSK's own roles opens. A role someone made has the one chosen for it. */
export const DASHBOARD_OF: Record<AdminRole, Dashboard> = {
  super_admin: 'platform',
  operations: 'operations',
  finance: 'finance',
  support: 'support',
  verification: 'business',
  rider_ops: 'riders',
  marketing: 'marketing',
  analyst: 'analytics',
  read_only: 'viewer',
};

interface WidgetSpec {
  label: string;
  /** What exactly it counts. */
  note: string;
  section: AdminSection;
  /** `change` is a percentage against the period before. */
  kind: 'count' | 'money' | 'percent' | 'change' | 'minutes' | 'text';
  /** The list with the records it counts. Opened only by those who may see that list. */
  path?: string;
  /** Counted over the chosen days. The others are of this moment. */
  period?: true;
  /** Also for whoever studies growth, as a total without the records behind it. */
  totals?: true;
  /** More than nothing here needs a person. */
  alert?: true;
}
const w = <T extends Record<string, WidgetSpec>>(all: T): Record<keyof T & string, WidgetSpec> => all;

export const WIDGETS = w({
  // ---- Orders and deliveries ----
  orders_all: {
    label: 'Total orders',
    note: 'Since KIOSK started',
    section: 'orders',
    kind: 'count',
    path: '/orders',
    totals: true,
  },
  orders_today: {
    label: 'Orders today',
    note: 'Placed since midnight',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=today',
    totals: true,
  },
  orders_active: {
    label: 'Active orders',
    note: 'Not delivered or cancelled yet',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=progress',
    totals: true,
  },
  orders_pending: {
    label: 'Waiting for the shop',
    note: 'Placed and not accepted',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=pending',
    totals: true,
  },
  orders_preparing: {
    label: 'Being prepared',
    note: 'Accepted or in the kitchen',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=kitchen',
  },
  orders_awaiting_rider: {
    label: 'Waiting for a rider',
    note: 'Ready to collect, offered to riders',
    section: 'orders',
    kind: 'count',
    path: '/dispatch',
    alert: true,
  },
  orders_unassigned: {
    label: 'Unassigned orders',
    note: 'Open deliveries no rider has yet',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=unassigned',
  },
  deliveries_active: {
    label: 'Active deliveries',
    note: 'Trips a rider has taken',
    section: 'orders',
    kind: 'count',
    path: '/live/deliveries',
    totals: true,
  },
  deliveries_late: {
    label: 'Delayed deliveries',
    note: 'Past the hour customers are promised',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=late',
    alert: true,
  },
  deliveries_failed: {
    label: 'Failed deliveries',
    note: 'The rider couldn’t hand it over',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=failed',
    period: true,
    alert: true,
  },
  orders_completed: {
    label: 'Completed orders',
    note: 'Delivered or collected',
    section: 'orders',
    kind: 'count',
    path: '/orders?view=delivered',
    period: true,
    totals: true,
  },
  completion_rate: {
    label: 'Delivery completion',
    note: 'Of the deliveries that ended',
    section: 'orders',
    kind: 'percent',
    period: true,
    totals: true,
  },
  cancellation_rate: {
    label: 'Cancellation rate',
    note: 'Orders cancelled or rejected',
    section: 'orders',
    kind: 'percent',
    path: '/orders?view=cancelled',
    period: true,
    totals: true,
  },
  // ---- Riders ----
  riders_active: {
    label: 'Active riders',
    note: 'Online now',
    section: 'riders',
    kind: 'count',
    path: '/riders?view=working',
    totals: true,
  },
  riders_available: {
    label: 'Available riders',
    note: 'Online with no job',
    section: 'riders',
    kind: 'count',
    path: '/riders?view=online',
    totals: true,
  },
  riders_delivering: {
    label: 'Riders on delivery',
    note: 'On a trip now',
    section: 'riders',
    kind: 'count',
    path: '/riders?view=on_delivery',
    totals: true,
  },
  riders_waiting: {
    label: 'Rider applications',
    note: 'Waiting for a decision',
    section: 'riders',
    kind: 'count',
    path: '/riders/applications',
    alert: true,
  },
  riders_documents: {
    label: 'Rider papers running out',
    note: 'Expired, or within 30 days',
    section: 'riders',
    kind: 'count',
    path: '/riders?view=documents',
    alert: true,
  },
  riders_cash: {
    label: 'Cash with riders',
    note: 'Collected and not handed in',
    section: 'riders',
    kind: 'money',
    path: '/riders?view=cash',
  },
  riders_suspended: {
    label: 'Suspended riders',
    note: 'Can’t take jobs',
    section: 'riders',
    kind: 'count',
    path: '/riders?view=suspended',
  },
  riders_on_time: {
    label: 'Riders on time',
    note: 'Of the orders riders delivered',
    section: 'riders',
    kind: 'percent',
    path: '/analytics/riders',
    period: true,
    totals: true,
  },
  // ---- Businesses ----
  businesses_all: {
    label: 'Registered businesses',
    note: 'Every business, whatever its state',
    section: 'businesses',
    kind: 'count',
    path: '/businesses',
    totals: true,
  },
  businesses_waiting: {
    label: 'Pending applications',
    note: 'Waiting for a decision',
    section: 'approvals',
    kind: 'count',
    path: '/approvals',
    alert: true,
  },
  businesses_approved: {
    label: 'Approved businesses',
    note: 'Allowed to trade on KIOSK',
    section: 'businesses',
    kind: 'count',
    path: '/businesses?view=active',
    totals: true,
  },
  businesses_rejected: {
    label: 'Rejected applications',
    note: 'Turned down',
    section: 'approvals',
    kind: 'count',
    path: '/approvals?view=rejected',
  },
  businesses_suspended: {
    label: 'Suspended businesses',
    note: 'Stopped by staff or a missing licence',
    section: 'businesses',
    kind: 'count',
    path: '/businesses?view=suspended',
  },
  businesses_active: {
    label: 'Active businesses',
    note: 'Sold something in the last 30 days',
    section: 'businesses',
    kind: 'count',
    path: '/businesses?view=selling',
    totals: true,
  },
  businesses_online: {
    label: 'Businesses online',
    note: 'Open and taking orders now',
    section: 'businesses',
    kind: 'count',
    path: '/businesses?view=open',
    totals: true,
  },
  businesses_ordering: {
    label: 'Receiving orders',
    note: 'Businesses with an order',
    section: 'businesses',
    kind: 'count',
    path: '/analytics/businesses',
    period: true,
    totals: true,
  },
  businesses_new: {
    label: 'New registrations',
    note: 'Businesses that applied',
    section: 'businesses',
    kind: 'count',
    path: '/businesses?view=new',
    period: true,
    totals: true,
  },
  businesses_issues: {
    label: 'With unresolved issues',
    note: 'An open complaint, dispute or case',
    section: 'businesses',
    kind: 'count',
    path: '/businesses/complaints',
    alert: true,
  },
  // ---- Customers ----
  customers_all: {
    label: 'Customers',
    note: 'Open accounts',
    section: 'customers',
    kind: 'count',
    path: '/customers',
    totals: true,
  },
  customers_online: {
    label: 'Active customers',
    note: 'Used the app in the last 30 minutes',
    section: 'customers',
    kind: 'count',
    path: '/customers?view=active',
    totals: true,
  },
  customers_new: {
    label: 'New customers',
    note: 'Joined',
    section: 'customers',
    kind: 'count',
    path: '/customers?view=new',
    period: true,
    totals: true,
  },
  customers_ordering: {
    label: 'Customers who ordered',
    note: 'At least one order',
    section: 'customers',
    kind: 'count',
    path: '/analytics/customers',
    period: true,
    totals: true,
  },
  customers_repeat: {
    label: 'Repeat customers',
    note: 'Ordered more than once',
    section: 'customers',
    kind: 'count',
    path: '/analytics/customers',
    period: true,
    totals: true,
  },
  customers_kept: {
    label: 'Customer retention',
    note: 'Ordered in the period before, and again in this one',
    section: 'customers',
    kind: 'percent',
    path: '/analytics/retention',
    period: true,
    totals: true,
  },
  // ---- Money ----
  gmv: {
    label: 'GMV',
    note: 'Goods delivered. Most of it belongs to the shops',
    section: 'finance',
    kind: 'money',
    path: '/finance/overview',
    period: true,
    totals: true,
  },
  collections: {
    label: 'Customer collections',
    note: 'Payments confirmed in the ledger',
    section: 'finance',
    kind: 'money',
    path: '/finance/overview',
    period: true,
  },
  revenue: {
    label: 'Platform revenue',
    note: 'What KIOSK earned after costs of each order',
    section: 'finance',
    kind: 'money',
    path: '/finance',
    period: true,
    totals: true,
  },
  commissions: {
    label: 'Commissions',
    note: 'KIOSK’s share of sales',
    section: 'finance',
    kind: 'money',
    path: '/finance/ledger?account=commission_revenue',
    period: true,
  },
  delivery_fees: {
    label: 'Delivery fees',
    note: 'Paid by customers, before rider pay',
    section: 'finance',
    kind: 'money',
    path: '/finance/ledger?account=delivery_revenue',
    period: true,
  },
  service_fees: {
    label: 'Service fees',
    note: 'Paid by customers',
    section: 'finance',
    kind: 'money',
    path: '/finance/ledger?account=service_fee_revenue',
    period: true,
  },
  rider_pay: {
    label: 'Rider compensation',
    note: 'Earned by riders',
    section: 'finance',
    kind: 'money',
    path: '/finance/ledger?account=rider_cost',
    period: true,
  },
  settled: {
    label: 'Merchant settlements',
    note: 'Sent to businesses',
    section: 'payouts',
    kind: 'money',
    path: '/payouts?view=business',
    period: true,
  },
  riders_paid: {
    label: 'Rider payouts',
    note: 'Sent to riders',
    section: 'payouts',
    kind: 'money',
    path: '/payouts?view=rider',
    period: true,
  },
  refunded: {
    label: 'Refunds',
    note: 'Agreed, on the books',
    section: 'refunds',
    kind: 'money',
    path: '/refunds',
    period: true,
  },
  merchant_balances: {
    label: 'Merchant balances',
    note: 'Owed to businesses now',
    section: 'finance',
    kind: 'money',
    path: '/finance/ledger?account=business_payable',
  },
  rider_liabilities: {
    label: 'Rider liabilities',
    note: 'Owed to riders now',
    section: 'finance',
    kind: 'money',
    path: '/finance/ledger?account=rider_payable',
  },
  settlements_pending: {
    label: 'Pending settlements',
    note: 'Prepared for businesses, not sent',
    section: 'payouts',
    kind: 'count',
    path: '/payouts?view=waiting',
    alert: true,
  },
  payouts_pending: {
    label: 'Pending payouts',
    note: 'Prepared for riders, not sent',
    section: 'payouts',
    kind: 'count',
    path: '/payouts?view=waiting',
    alert: true,
  },
  refunds_waiting: {
    label: 'Refund requests',
    note: 'Waiting for a decision',
    section: 'refunds',
    kind: 'count',
    path: '/refunds',
    alert: true,
  },
  payments_failed: {
    label: 'Failed payments',
    note: 'Refused, or never answered',
    section: 'transactions',
    kind: 'count',
    path: '/transactions?view=failed',
    period: true,
    alert: true,
  },
  payments_unreconciled: {
    label: 'Unreconciled payments',
    note: 'Money without an order, or without an answer',
    section: 'transactions',
    kind: 'count',
    path: '/transactions?view=unmatched',
    alert: true,
  },
  // ---- Support ----
  tickets_open: {
    label: 'Open tickets',
    note: 'Not resolved yet',
    section: 'support',
    kind: 'count',
    path: '/support',
  },
  tickets_unassigned: {
    label: 'Unassigned tickets',
    note: 'Nobody has taken them',
    section: 'support',
    kind: 'count',
    path: '/support?view=unassigned',
    alert: true,
  },
  tickets_urgent: {
    label: 'High-priority complaints',
    note: 'Urgent or high, still open',
    section: 'support',
    kind: 'count',
    path: '/support?view=urgent',
    alert: true,
  },
  tickets_unanswered: {
    label: 'Pending responses',
    note: 'Nobody has answered yet',
    section: 'support',
    kind: 'count',
    path: '/support?view=unanswered',
    alert: true,
  },
  tickets_resolved: {
    label: 'Resolved today',
    note: 'Since midnight',
    section: 'support',
    kind: 'count',
    path: '/support?view=resolved',
  },
  tickets_minutes: {
    label: 'Average resolution time',
    note: 'From opened to resolved',
    section: 'support',
    kind: 'minutes',
    path: '/support/times',
    period: true,
  },
  disputes_open: {
    label: 'Order disputes',
    note: 'Still open',
    section: 'disputes',
    kind: 'count',
    path: '/disputes',
    alert: true,
  },
  // ---- Marketing ----
  promo_orders: {
    label: 'Orders from promotions',
    note: 'With an offer or a code',
    section: 'promotions',
    kind: 'count',
    path: '/promotions/analytics',
    period: true,
    totals: true,
  },
  promo_running: {
    label: 'Active campaigns',
    note: 'KIOSK’s offers and approved adverts running now',
    section: 'promotions',
    kind: 'count',
    path: '/promotions',
  },
  promo_ending: {
    label: 'Expiring promotions',
    note: 'End within 7 days',
    section: 'promotions',
    kind: 'count',
    path: '/promotions?view=coupons',
  },
  coupon_uses: {
    label: 'Coupon usage',
    note: 'Orders with a code',
    section: 'promotions',
    kind: 'count',
    path: '/promotions?view=coupons',
    period: true,
    totals: true,
  },
  referrals_paid: {
    label: 'Successful referrals',
    note: 'Friends who joined and ordered',
    section: 'promotions',
    kind: 'count',
    path: '/promotions?view=referrals',
    period: true,
    totals: true,
  },
  promo_spend: {
    label: 'Promotion spending',
    note: 'Discounts and rewards KIOSK paid for',
    section: 'promotions',
    kind: 'money',
    path: '/promotions/analytics',
    period: true,
    totals: true,
  },
  // ---- Growth, in totals ----
  orders_growth: {
    label: 'Order growth',
    note: 'Against the period before',
    section: 'growth',
    kind: 'change',
    path: '/growth',
    period: true,
  },
  gmv_growth: {
    label: 'GMV growth',
    note: 'Against the period before',
    section: 'growth',
    kind: 'change',
    path: '/growth',
    period: true,
  },
  revenue_growth: {
    label: 'Revenue trend',
    note: 'Against the period before',
    section: 'growth',
    kind: 'change',
    path: '/growth',
    period: true,
  },
  businesses_growth: {
    label: 'Business growth',
    note: 'More businesses than when the period began',
    section: 'growth',
    kind: 'change',
    path: '/analytics/businesses',
    period: true,
  },
  place_top: {
    label: 'Strongest neighbourhood',
    note: 'By goods delivered',
    section: 'growth',
    kind: 'text',
    path: '/analytics/places',
    period: true,
  },
  category_top: {
    label: 'Strongest category',
    note: 'By goods delivered',
    section: 'growth',
    kind: 'text',
    path: '/analytics/categories',
    period: true,
  },
  // ---- The platform ----
  health_bad: {
    label: 'Parts needing a look',
    note: 'Of what KIOSK measures about itself',
    section: 'health',
    kind: 'count',
    path: '/health',
    alert: true,
  },
});
export type WidgetKey = keyof typeof WIDGETS;
export const WIDGET_KEYS = Object.keys(WIDGETS) as [WidgetKey, ...WidgetKey[]];

/** Whether someone may see a figure. The API asks before counting it. */
export const maySeeWidget = (key: WidgetKey, sections: readonly AdminSection[]) =>
  sections.includes(WIDGETS[key].section) || Boolean(WIDGETS[key].totals && sections.includes('growth'));

/** What a dashboard shows besides figures. Each needs one of the parts, and the power if it names one. */
export const BLOCKS = {
  live: { label: 'Live map', any: ['orders', 'riders'], power: 'locate' },
  problems: { label: 'Needs a person', any: null },
  unassigned: { label: 'Waiting for a rider', any: ['riders'], power: 'dispatch' },
  late: { label: 'Delivery issues', any: ['orders'] },
  feed: { label: 'Order activity', any: ['orders'] },
  health: { label: 'System monitoring', any: ['health'] },
  manage: { label: 'Platform management', any: null },
  owed: { label: 'Money KIOSK holds for others', any: ['finance'] },
  collected: { label: 'Collections by method', any: ['finance'] },
  checks: { label: 'Reconciliation', any: ['finance'] },
  applications: { label: 'Oldest applications', any: ['approvals'] },
  sellers: { label: 'Business performance', any: ['businesses'] },
  riderboard: { label: 'Rider performance', any: ['riders'] },
  tickets: { label: 'Answer these first', any: ['support'] },
  disputes: { label: 'Open disputes', any: ['disputes'] },
  offers: { label: 'Running promotions', any: ['promotions'] },
  categories: { label: 'Sales by category', any: ['growth'] },
  places: { label: 'Sales by neighbourhood', any: ['growth'] },
} as const satisfies Record<
  string,
  { label: string; any: readonly AdminSection[] | null; power?: AdminPower }
>;
export type Block = keyof typeof BLOCKS;
export const BLOCK_KEYS = Object.keys(BLOCKS) as [Block, ...Block[]];

/** A line for each of one or two things, day by day. */
export const DASHBOARD_CHARTS = {
  sales: { label: 'Goods delivered', names: ['GMV'], section: 'growth', money: true },
  money: {
    label: 'Collected and earned',
    names: ['Collected', 'KIOSK’s revenue'],
    section: 'finance',
    money: true,
  },
  deliveries: { label: 'Deliveries', names: ['Delivered', 'Failed'], section: 'orders', money: false },
  registrations: {
    label: 'Business applications',
    names: ['Applied', 'Approved'],
    section: 'approvals',
    money: false,
  },
  trips: { label: 'Trips', names: ['Finished', 'Failed deliveries'], section: 'riders', money: false },
  tickets: { label: 'Tickets', names: ['Opened', 'Resolved'], section: 'support', money: false },
  customers: { label: 'Customers', names: ['Joined', 'Ordered'], section: 'growth', money: false },
  offers: { label: 'Orders with an offer', names: ['With an offer'], section: 'promotions', money: false },
  orders: { label: 'Orders', names: ['Placed', 'Delivered'], section: 'orders', money: false },
} as const satisfies Record<
  string,
  { label: string; names: readonly string[]; section: AdminSection; money: boolean }
>;
export type DashboardChart = keyof typeof DASHBOARD_CHARTS;
export const CHART_KEYS = Object.keys(DASHBOARD_CHARTS) as [DashboardChart, ...DashboardChart[]];

interface DashboardSpec {
  title: string;
  note: string;
  /** The period it opens with, in days. */
  days: number;
  groups: { title: string; widgets: WidgetKey[] }[];
  charts: DashboardChart[];
  blocks: Block[];
}
export const DASHBOARD: Record<Dashboard, DashboardSpec> = {
  platform: {
    title: 'Platform overview',
    note: 'All of KIOSK, right now',
    days: 1,
    groups: [
      {
        title: 'Platform',
        widgets: [
          'orders_today',
          'deliveries_active',
          'orders_pending',
          'orders_completed',
          'customers_online',
          'businesses_all',
          'riders_active',
          'gmv',
          'revenue',
          'payments_failed',
          'orders_all',
        ],
      },
      {
        title: 'Live operations',
        widgets: [
          'orders_active',
          'riders_available',
          'riders_delivering',
          'orders_unassigned',
          'deliveries_late',
          'deliveries_failed',
        ],
      },
      {
        title: 'Money',
        widgets: [
          'collections',
          'commissions',
          'delivery_fees',
          'service_fees',
          'rider_pay',
          'settled',
          'riders_paid',
          'refunded',
          'payments_unreconciled',
        ],
      },
    ],
    charts: ['sales'],
    blocks: ['live', 'problems', 'feed', 'health', 'manage'],
  },
  operations: {
    title: 'Operations overview',
    note: 'Orders and deliveries as they happen',
    days: 1,
    groups: [
      {
        title: 'Orders',
        widgets: [
          'orders_active',
          'orders_pending',
          'orders_preparing',
          'orders_awaiting_rider',
          'orders_unassigned',
        ],
      },
      {
        title: 'Deliveries',
        widgets: [
          'deliveries_active',
          'riders_available',
          'deliveries_late',
          'deliveries_failed',
          'completion_rate',
        ],
      },
    ],
    charts: ['deliveries'],
    blocks: ['live', 'unassigned', 'late', 'problems', 'feed'],
  },
  finance: {
    title: 'Finance overview',
    note: 'From the ledger. What belongs to others is never counted as KIOSK’s',
    days: 30,
    groups: [
      {
        title: 'Came in',
        widgets: ['gmv', 'collections', 'revenue', 'commissions', 'delivery_fees', 'service_fees'],
      },
      {
        title: 'Owed, and waiting for you',
        widgets: [
          'merchant_balances',
          'rider_liabilities',
          'settlements_pending',
          'payouts_pending',
          'refunds_waiting',
          'payments_failed',
          'payments_unreconciled',
        ],
      },
    ],
    charts: ['money'],
    blocks: ['checks', 'collected', 'owed', 'problems'],
  },
  business: {
    title: 'Business overview',
    note: 'Applications, approvals and how businesses are doing',
    days: 30,
    groups: [
      {
        title: 'Applications',
        widgets: ['businesses_waiting', 'businesses_new', 'businesses_rejected'],
      },
      {
        title: 'Businesses',
        widgets: [
          'businesses_all',
          'businesses_approved',
          'businesses_active',
          'businesses_online',
          'businesses_ordering',
          'businesses_suspended',
          'businesses_issues',
        ],
      },
    ],
    charts: ['registrations'],
    blocks: ['applications', 'sellers', 'problems'],
  },
  support: {
    title: 'Support overview',
    note: 'Who is waiting for an answer',
    days: 7,
    groups: [
      {
        title: 'Tickets',
        widgets: [
          'tickets_open',
          'tickets_unassigned',
          'tickets_urgent',
          'tickets_unanswered',
          'tickets_resolved',
          'tickets_minutes',
        ],
      },
      { title: 'Disputes and refunds', widgets: ['disputes_open', 'refunds_waiting'] },
    ],
    charts: ['tickets'],
    blocks: ['tickets', 'disputes', 'problems'],
  },
  riders: {
    title: 'Rider operations overview',
    note: 'Riders at work, their papers and their cash',
    days: 7,
    groups: [
      {
        title: 'At work',
        widgets: [
          'riders_active',
          'riders_available',
          'riders_delivering',
          'orders_awaiting_rider',
          'deliveries_late',
          'riders_on_time',
        ],
      },
      {
        title: 'Riders',
        widgets: ['riders_waiting', 'riders_documents', 'riders_cash', 'riders_suspended', 'tickets_open'],
      },
    ],
    charts: ['trips'],
    blocks: ['live', 'riderboard', 'unassigned', 'tickets', 'problems'],
  },
  marketing: {
    title: 'Marketing overview',
    note: 'Who joins, who comes back, and what offers cost',
    days: 30,
    groups: [
      {
        title: 'Customers',
        widgets: ['customers_new', 'customers_ordering', 'customers_repeat'],
      },
      {
        title: 'Campaigns',
        widgets: [
          'promo_running',
          'promo_ending',
          'promo_orders',
          'coupon_uses',
          'referrals_paid',
          'promo_spend',
        ],
      },
    ],
    charts: ['customers', 'offers'],
    blocks: ['offers', 'problems'],
  },
  analytics: {
    title: 'Analytics overview',
    note: 'Totals only. Nothing here names a customer',
    days: 30,
    groups: [
      { title: 'Growth', widgets: ['orders_growth', 'gmv_growth', 'revenue_growth', 'businesses_growth'] },
      {
        title: 'Customers and service',
        widgets: [
          'customers_new',
          'customers_kept',
          'riders_on_time',
          'cancellation_rate',
          'place_top',
          'category_top',
        ],
      },
    ],
    charts: ['sales', 'customers'],
    blocks: ['categories', 'places'],
  },
  viewer: {
    title: 'Overview',
    note: 'To look at. Nothing can be changed from this account',
    days: 1,
    groups: [
      {
        title: 'What you can see',
        widgets: [
          'orders_today',
          'orders_active',
          'deliveries_active',
          'customers_all',
          'businesses_approved',
          'businesses_online',
          'riders_active',
          'gmv',
          'revenue',
          'health_bad',
        ],
      },
    ],
    charts: ['orders'],
    blocks: ['feed'],
  },
};
export const widgetsOf = (dashboard: Dashboard): WidgetKey[] =>
  DASHBOARD[dashboard].groups.flatMap((g) => g.widgets);
