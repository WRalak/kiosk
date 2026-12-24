export const ROLES = ['customer', 'business', 'rider'] as const;
export type Role = (typeof ROLES)[number];

export const GRANT_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type GrantStatus = (typeof GRANT_STATUSES)[number];

export const STAFF_ROLES = ['owner', 'manager', 'cashier', 'order_manager', 'inventory_manager'] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];

export const STAFF_PERMISSIONS = [
  'orders',
  'sales',
  'products',
  'inventory',
  'promotions',
  'profile',
  'staff',
] as const;
export type StaffPermission = (typeof STAFF_PERMISSIONS)[number];

export const STAFF_ACCESS: Record<StaffRole, readonly StaffPermission[]> = {
  owner: STAFF_PERMISSIONS,
  manager: STAFF_PERMISSIONS.filter((p) => p !== 'staff'),
  cashier: ['orders', 'sales'],
  order_manager: ['orders'],
  inventory_manager: ['products', 'inventory'],
};

/**
 * Mombasa's neighbourhoods, for the launch. They become delivery zones in the database, and staff add those of other
 * cities there: nothing may assume this list is complete.
 */
export const MOMBASA_ESTATES = [
  'Bamburi',
  'Nyali',
  'Kisauni',
  'Mtwapa',
  'Likoni',
  'Tudor',
  'Changamwe',
  'Mombasa CBD',
] as const;
/** The name of a delivery zone. Which ones exist is up to each country's zones. */
export type Estate = string;

/** In the order they appear on the customer home screen. */
export const CATEGORIES = [
  { key: 'groceries', label: 'Groceries' },
  { key: 'kiosks', label: 'Kiosks and dukas' },
  { key: 'supermarkets', label: 'Supermarkets' },
  { key: 'convenience', label: 'Convenience stores' },
  { key: 'restaurants', label: 'Restaurants' },
  { key: 'pharmacy', label: 'Pharmacy' },
  { key: 'gas', label: 'Gas' },
  { key: 'bakery', label: 'Bakery' },
  { key: 'butchery', label: 'Butchery' },
  { key: 'mama_mboga', label: 'Mama mboga' },
  { key: 'fish', label: 'Fish market' },
  { key: 'drinks', label: 'Drinks' },
  { key: 'electronics', label: 'Electronics' },
  { key: 'fashion', label: 'Fashion' },
  { key: 'beauty', label: 'Beauty' },
  { key: 'hardware', label: 'Hardware' },
  { key: 'pets', label: 'Pets' },
  { key: 'household', label: 'Household' },
  { key: 'farm', label: 'Farm supplies' },
  { key: 'other', label: 'Other shops' },
] as const;
export type Category = (typeof CATEGORIES)[number]['key'];
export const CATEGORY_KEYS = CATEGORIES.map((c) => c.key) as [Category, ...Category[]];

export const DELIVERY_MODES = ['kiosk_rider', 'own_staff', 'pickup'] as const;
export const VEHICLES = ['motorbike', 'bicycle', 'tuktuk', 'car', 'van'] as const;
export type Vehicle = (typeof VEHICLES)[number];
export const BUSINESS_STATUSES = ['pending', 'active', 'suspended'] as const;
export const RIDER_STATUSES = ['offline', 'online', 'on_delivery'] as const;

export const ORDER_STATUSES = [
  'pending',
  'accepted',
  'preparing',
  'ready',
  'rider_assigned',
  'picked_up',
  'on_the_way',
  'delivered',
  'cancelled',
  'rejected',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];
export const CLOSED_ORDER_STATUSES = ['delivered', 'cancelled', 'rejected'] as const satisfies OrderStatus[];

export const PAYMENT_STATUSES = ['unpaid', 'processing', 'paid', 'failed', 'refunded'] as const;

export const ADMIN_ROLES = [
  'super_admin',
  'operations',
  'finance',
  'support',
  'verification',
  'rider_ops',
] as const;
export type AdminRole = (typeof ADMIN_ROLES)[number];

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  operations: 'Operations Manager',
  finance: 'Finance Manager',
  support: 'Customer Support',
  verification: 'Business Verification Officer',
  rider_ops: 'Rider Operations Manager',
};

export const ADMIN_SECTIONS = [
  'overview',
  'orders',
  'zones',
  'businesses',
  'approvals',
  'riders',
  'customers',
  'categories',
  'products',
  'promotions',
  'finance',
  'payouts',
  'transactions',
  'refunds',
  'disputes',
  'support',
  'compliance',
  'reports',
  'health',
  'settings',
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

/** Which sections each staff role may open. The API enforces this; the admin sidebar only mirrors it. */
export const ADMIN_ACCESS: Record<AdminRole, readonly AdminSection[]> = {
  super_admin: ADMIN_SECTIONS,
  operations: [
    'overview',
    'orders',
    'businesses',
    'riders',
    'customers',
    'categories',
    'products',
    'zones',
    'promotions',
    'refunds',
    'disputes',
    'support',
    'reports',
    'health',
  ],
  finance: ['overview', 'orders', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'reports'],
  support: ['overview', 'orders', 'customers', 'refunds', 'disputes', 'support'],
  verification: ['overview', 'businesses', 'approvals', 'compliance'],
  rider_ops: ['overview', 'orders', 'riders', 'zones', 'compliance', 'reports'],
};

/** Actions on money need more than opening the page. The API checks these; the console only hides buttons. */
export const ADMIN_POWERS = {
  /** Commission, fees, pay, limits and every other rate. */
  prices: ['super_admin'],
  payouts: ['super_admin', 'finance'],
  refunds: ['super_admin', 'finance', 'operations'],
  ledger: ['super_admin', 'finance'],
  /** Counting in cash that a rider brings to the office. */
  cash: ['super_admin', 'finance', 'rider_ops'],
  /** Changing where a business is paid. */
  tills: ['super_admin', 'verification'],
  suspend: ['super_admin', 'operations', 'verification', 'rider_ops'],
  /** Taking a job off a rider who isn't coming, so another can have it. */
  dispatch: ['super_admin', 'operations', 'support', 'rider_ops'],
  staff: ['super_admin'],
} as const satisfies Record<string, readonly AdminRole[]>;
export type AdminPower = keyof typeof ADMIN_POWERS;
export const hasPower = (role: AdminRole, power: AdminPower) =>
  (ADMIN_POWERS[power] as readonly AdminRole[]).includes(role);

/** What can break. The API counts these, and staff see them on the System health page. */
export const FAULT_KINDS = ['server', 'job', 'mpesa', 'money', 'sms', 'push', 'app', 'console'] as const;
export type FaultKind = (typeof FAULT_KINDS)[number];
export const INCIDENT_LEVELS = ['critical', 'warning'] as const;
export type IncidentLevel = (typeof INCIDENT_LEVELS)[number];

export const KIOSK_ENVS = ['development', 'staging', 'production'] as const;
export type KioskEnv = (typeof KIOSK_ENVS)[number];

/** Works only when KIOSK_ENV is not production. */
export const TEST_OTP = '246810';
/** The longest side, in pixels, of the two sizes product photos are served in. */
export const PHOTO_WIDTHS = { tiny: 240, small: 480, large: 1080 } as const;
export type PhotoSize = keyof typeof PHOTO_WIDTHS;

/** How long a phone's access key works before the app swaps it for a new one. */
export const ACCESS_MINUTES = 30;
export const OTP_RESEND_SECONDS = 30;
/**
 * From the designs, and shown until SUPPORT_PHONE (console) and EXPO_PUBLIC_SUPPORT_PHONE (app) are set. Production
 * refuses it.
 */
export const PLACEHOLDER_PHONE = '0800 720 000';

export const PROMOTION_TYPES = ['percent', 'fixed', 'bogo', 'deal', 'free_delivery'] as const;
export type PromotionType = (typeof PROMOTION_TYPES)[number];

export const STOCK_REASONS = ['restock', 'adjustment', 'damaged', 'return'] as const;

/** How a sale at the counter was paid. */
export const COUNTER_METHODS = ['cash', 'mobile_money', 'credit'] as const;
export type CounterMethod = (typeof COUNTER_METHODS)[number];

export const MPESA_WAIT_SECONDS = 60;

/** Approximate centres [lng, lat], used when someone picks an estate instead of sharing their location. */
export const ESTATE_CENTRES: Record<(typeof MOMBASA_ESTATES)[number], [number, number]> = {
  Bamburi: [39.717, -3.997],
  Nyali: [39.713, -4.033],
  Kisauni: [39.692, -4.012],
  Mtwapa: [39.736, -3.943],
  Likoni: [39.662, -4.086],
  Tudor: [39.665, -4.04],
  Changamwe: [39.629, -4.027],
  'Mombasa CBD': [39.668, -4.062],
};

/** The coast from Kilifi to Diani, roughly. East of it is sea. */
export const COAST: [number, number][] = [
  [39.86, -3.63],
  [39.76, -3.93],
  [39.742, -3.98],
  [39.728, -4.02],
  [39.72, -4.045],
  [39.69, -4.068],
  [39.68, -4.085],
  [39.665, -4.105],
  [39.6, -4.28],
];

/** What a business may do to an order, and from which status. */
export const BUSINESS_ORDER_MOVES = {
  accepted: ['pending'],
  rejected: ['pending'],
  preparing: ['accepted'],
  ready: ['preparing'],
  cancelled: ['accepted', 'preparing'],
  on_the_way: ['ready'],
  delivered: ['ready', 'on_the_way'],
} as const satisfies Partial<Record<OrderStatus, readonly OrderStatus[]>>;
export type BusinessOrderMove = keyof typeof BUSINESS_ORDER_MOVES;

export const FAIL_REASONS = [
  { key: 'no_answer', label: 'Customer not answering' },
  { key: 'bad_address', label: 'Wrong or unclear address' },
  { key: 'refused', label: 'Customer refused the order' },
  { key: 'no_cash', label: 'Customer can’t pay cash' },
  { key: 'unsafe', label: 'Unsafe to deliver' },
] as const;
export const FAIL_REASON_KEYS = FAIL_REASONS.map((r) => r.key) as unknown as [string, ...string[]];

export const DOCUMENT_TYPES = [
  'national_id',
  'business_permit',
  'shop_front',
  'driving_licence',
  'insurance',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
/** What an applicant must send before staff can approve them. */
export const REQUIRED_DOCUMENTS = {
  business: ['national_id', 'business_permit'],
  rider: ['national_id', 'driving_licence', 'insurance'],
  bicycle: ['national_id'],
} as const satisfies Record<string, readonly DocumentType[]>;
