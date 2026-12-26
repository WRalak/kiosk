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
/** The pictures a category can have. The apps ship them, so a new picture needs a new version of the apps. */
export const CATEGORY_ICONS = [
  'groceries',
  'kiosks',
  'supermarkets',
  'convenience',
  'restaurants',
  'pharmacy',
  'gas',
  'bakery',
  'butchery',
  'mama_mboga',
  'fish',
  'drinks',
  'electronics',
  'fashion',
  'beauty',
  'hardware',
  'pets',
  'household',
  'farm',
  'wine',
  'beer',
  'dress',
  'fabric',
  'bag',
  'other',
] as const;
export type CategoryIcon = (typeof CATEGORY_ICONS)[number];
/** The key of a category. Staff add their own, so it is any key and the API checks that it exists. */
export type Category = string;
interface FirstCategory {
  key: string;
  label: string;
  icon: CategoryIcon;
  parent?: string;
  /** Selling here needs a licence and a buyer who is old enough. */
  restricted?: true;
}
const main = (key: CategoryIcon, label: string): FirstCategory => ({ key, label, icon: key });
const under =
  (parent: string, icon: CategoryIcon, restricted?: true) =>
  (key: string, label: string, own: Partial<FirstCategory> = {}): FirstCategory => ({
    key,
    label,
    icon,
    parent,
    ...(restricted && { restricted }),
    ...own,
  });
const drink = under('wines_spirits', 'wine', true);
const wear = under('african_fashion', 'dress');
/** What a new database starts with. From then on the list is the `categories` table, which staff change. */
export const FIRST_CATEGORIES: readonly FirstCategory[] = [
  main('groceries', 'Groceries'),
  main('kiosks', 'Kiosks and dukas'),
  main('supermarkets', 'Supermarkets'),
  main('convenience', 'Convenience stores'),
  main('restaurants', 'Restaurants'),
  main('pharmacy', 'Pharmacy'),
  main('gas', 'Gas'),
  main('bakery', 'Bakery'),
  main('butchery', 'Butchery'),
  main('mama_mboga', 'Mama mboga'),
  main('fish', 'Fish market'),
  main('drinks', 'Drinks'),
  main('electronics', 'Electronics'),
  main('fashion', 'Fashion'),
  { key: 'african_fashion', label: 'African fashion and clothing', icon: 'dress' },
  { key: 'wines_spirits', label: 'Wines, spirits and bars', icon: 'wine', restricted: true },
  main('beauty', 'Beauty'),
  main('hardware', 'Hardware'),
  main('pets', 'Pets'),
  main('household', 'Household'),
  main('farm', 'Farm supplies'),
  main('other', 'Other shops'),
  drink('wine_shops', 'Wine shops'),
  drink('spirits_liquor', 'Spirits and liquor stores'),
  drink('licensed_bars', 'Licensed bars'),
  drink('pubs_lounges', 'Pubs and lounges'),
  drink('beer_distributors', 'Beer distributors', { icon: 'beer' }),
  under('wines_spirits', 'drinks')('soft_drinks', 'Non-alcoholic drinks shops'),
  wear('ankara_dresses', 'Ankara dresses'),
  wear('kitenge', 'Kitenge clothing'),
  wear('african_prints', 'African print fashion'),
  wear('kente', 'Kente clothing'),
  wear('dashikis', 'Dashikis'),
  wear('traditional_wear', 'Traditional African wear'),
  wear('mens_fashion', 'Men’s fashion'),
  wear('womens_fashion', 'Women’s fashion'),
  wear('childrens_clothing', 'Children’s clothing'),
  wear('custom_outfits', 'Custom African outfits'),
  wear('fabrics', 'Fabrics and textiles', { icon: 'fabric' }),
  wear('shoes_bags', 'Shoes, bags and accessories', { icon: 'bag' }),
];

export const DELIVERY_MODES = ['kiosk_rider', 'own_staff', 'pickup'] as const;
export const VEHICLES = ['motorbike', 'bicycle', 'on_foot', 'tuktuk', 'car', 'van'] as const;
export type Vehicle = (typeof VEHICLES)[number];
/** No plate, driving licence or motor insurance. */
export const WITHOUT_MOTOR: readonly Vehicle[] = ['bicycle', 'on_foot'];
export const hasMotor = (vehicle: Vehicle) => !WITHOUT_MOTOR.includes(vehicle);
/** The longest trip offered to someone who walks. */
export const WALK_KM = 3;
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
  'marketing',
  'analyst',
  'read_only',
] as const;
/** The roles KIOSK comes with. Super admins add their own in the console, so a role from the server is any `roleKey`. */
export type AdminRole = (typeof ADMIN_ROLES)[number];
/** What the key of a role someone made starts with, so it can never be taken for one of KIOSK's own. */
export const CUSTOM_ROLE = 'custom_';
export const isBuiltIn = (role: string): role is AdminRole =>
  (ADMIN_ROLES as readonly string[]).includes(role);

export const ADMIN_ROLE_LABELS: Record<AdminRole, string> = {
  super_admin: 'Super Admin',
  operations: 'Operations Admin',
  finance: 'Finance Admin',
  support: 'Customer Support Admin',
  verification: 'Business Admin',
  rider_ops: 'Rider Operations Admin',
  marketing: 'Marketing Admin',
  analyst: 'Analytics Admin',
  read_only: 'Read-Only Admin',
};
export const ADMIN_ROLE_NOTES: Record<AdminRole, string> = {
  super_admin: 'Everything, including the administration team',
  operations: 'Orders, deliveries, dispatch and riders',
  finance: 'Transactions, commissions, settlements, refunds and payouts',
  support: 'Customers, complaints, disputes and tickets',
  verification: 'Business registration, verification, branches and approvals',
  rider_ops: 'Riders, their applications, zones and cash',
  marketing: 'Promotions, campaigns, coupons and announcements',
  analyst: 'Reports, metrics and business intelligence, in totals only',
  read_only: 'Looks at the parts it is given and changes nothing',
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
  'safety',
  'compliance',
  'audit',
  'privacy',
  'growth',
  'reports',
  'messaging',
  'health',
  'settings',
  'admins',
  'roles',
] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];

/**
 * Which sections each staff role may open until a super admin changes it in the console. The API reads what is in force
 * now (`services/permissions.ts`) and checks every request; the menu only mirrors it.
 */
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
    'safety',
    'growth',
    'reports',
    'messaging',
    'health',
  ],
  finance: ['overview', 'orders', 'finance', 'payouts', 'transactions', 'refunds', 'disputes', 'reports'],
  support: ['overview', 'orders', 'customers', 'refunds', 'disputes', 'support', 'safety', 'privacy'],
  verification: ['overview', 'businesses', 'approvals', 'categories', 'compliance'],
  rider_ops: ['overview', 'orders', 'riders', 'zones', 'support', 'compliance', 'reports'],
  marketing: ['overview', 'promotions', 'messaging', 'growth', 'reports'],
  /** Totals only: nothing that names a customer. */
  analyst: ['overview', 'growth', 'reports'],
  /** Nothing about money or named customers until a super admin adds it. */
  read_only: ['overview', 'orders', 'businesses', 'riders', 'categories', 'products', 'zones', 'promotions'],
};

/** Some actions need more than opening the page. These are the starting permissions; the API checks what is in force. */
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
  /** Reviewing, approving and rejecting registrations. Opening the page isn't enough. */
  verify_businesses: ['super_admin', 'verification'],
  verify_riders: ['super_admin', 'operations', 'rider_ops'],
  suspend: ['super_admin', 'operations', 'verification', 'rider_ops'],
  /** Giving a job to a rider, or taking it off one who isn't coming. */
  dispatch: ['super_admin', 'operations', 'support', 'rider_ops'],
  /** Making roles and saying what each may do, where staff work, and the rules about two people. */
  staff: ['super_admin'],
  /** Which goods need a licence and an adult, and where and when they may be sold. */
  restricted: ['super_admin'],
  /** Checking a shop's licence to sell them, and taking it away. */
  licences: ['super_admin', 'verification'],
  /** The four below never reach a super admin, nor anyone who can do more than the person using them. */
  admins_create: ['super_admin'],
  admins_update: ['super_admin'],
  admins_suspend: ['super_admin'],
  admins_delete: ['super_admin'],
  /** Seeing a phone number, email or address in full. Each time needs a reason and is recorded. */
  reveal: ['super_admin', 'operations', 'support', 'verification', 'rider_ops'],
  /** Seeing where riders are. Recorded. */
  locate: ['super_admin', 'operations', 'support', 'rider_ops'],
  /** Being the second person for something another person asked for. */
  approve: ['super_admin', 'finance'],
  /** Writing to many people at once. */
  messages: ['super_admin', 'operations', 'marketing'],
  /** Limiting what a customer may do, and closing a case with a decision. */
  safety: ['super_admin', 'operations'],
  /** Deleting an account or handing over someone's data, at their request. */
  privacy: ['super_admin', 'support'],
  /** Running safe background work again. */
  jobs: ['super_admin', 'operations'],
  /** Downloading reports. Each download is recorded. */
  exports: ['super_admin', 'operations', 'finance', 'rider_ops', 'marketing', 'analyst'],
} as const satisfies Record<string, readonly AdminRole[]>;
export type AdminPower = keyof typeof ADMIN_POWERS;
export const ADMIN_POWER_KEYS = Object.keys(ADMIN_POWERS) as [AdminPower, ...AdminPower[]];
export const ADMIN_POWER_LABELS: Record<AdminPower, string> = {
  prices: 'Change prices and rates',
  payouts: 'Prepare and approve payouts',
  refunds: 'Decide refunds and give credit',
  ledger: 'Record and correct ledger entries',
  cash: 'Count in cash from riders',
  tills: 'Change where a business is paid',
  verify_businesses: 'Review, approve and reject businesses',
  verify_riders: 'Review, approve and reject riders',
  suspend: 'Suspend, restore and close businesses and riders',
  dispatch: 'Give jobs to riders and take them back',
  staff: 'Manage roles, permissions and countries',
  restricted: 'Set the rules for alcohol and other age-restricted goods',
  licences: 'Check and withdraw licences to sell age-restricted goods',
  admins_create: 'Invite and create administrators',
  admins_update: 'Edit administrators, change roles, reset sign-ins',
  admins_suspend: 'Suspend, restore and sign out administrators',
  admins_delete: 'Delete administrators',
  reveal: 'See private details in full',
  locate: 'See where riders are',
  approve: 'Be the second person to approve',
  messages: 'Send messages to many people',
  safety: 'Restrict customers and decide cases',
  privacy: 'Carry out privacy requests',
  jobs: 'Run background work again',
  exports: 'Export reports',
};
/** What each is called where permissions are listed. `<part>.view` and `<part>.manage` are the other two kinds. */
export const ADMIN_POWER_CODES: Record<AdminPower, string> = {
  prices: 'pricing.manage',
  payouts: 'settlements.manage',
  refunds: 'refunds.approve',
  ledger: 'finance.adjust',
  cash: 'rider_cash.record',
  tills: 'business_tills.update',
  verify_businesses: 'business_applications.decide',
  verify_riders: 'rider_applications.decide',
  suspend: 'accounts.suspend',
  dispatch: 'deliveries.manage',
  staff: 'permissions.manage',
  restricted: 'restricted_goods.manage',
  licences: 'licences.decide',
  admins_create: 'admins.create',
  admins_update: 'admins.update',
  admins_suspend: 'admins.suspend',
  admins_delete: 'admins.delete',
  reveal: 'private_details.view',
  locate: 'rider_locations.view',
  approve: 'approvals.decide',
  messages: 'messages.send',
  safety: 'cases.decide',
  privacy: 'privacy_requests.decide',
  jobs: 'jobs.run',
  exports: 'reports.export',
};
/** Never given to anyone else, whatever the console asks for. */
export const OWNER_ONLY: readonly AdminPower[] = ['staff', 'restricted'];
/** Roles that never change anything, and the most each can ever open. An analyst sees totals only. */
export const ROLE_LIMITS: Partial<Record<AdminRole, readonly AdminSection[]>> = {
  analyst: ['overview', 'growth', 'reports'],
  read_only: ADMIN_SECTIONS,
};
/** The powers those roles can still be given, because they change nothing. */
export const LIMITED_POWERS: Partial<Record<AdminRole, readonly AdminPower[]>> = { analyst: ['exports'] };

/** What a role that may change a part can still be kept from doing anywhere. */
export const ADMIN_LIMITS = ['create', 'edit', 'delete'] as const;
export type AdminLimit = (typeof ADMIN_LIMITS)[number];
export const ADMIN_LIMIT_LABELS: Record<AdminLimit, string> = {
  create: 'Create new records',
  edit: 'Edit and decide',
  delete: 'Delete, retire and withdraw',
};
/** Parts with nothing in them to change, or whose every change has its own power. */
export const VIEW_ONLY_SECTIONS: readonly AdminSection[] = [
  'overview',
  'audit',
  'growth',
  'reports',
  'admins',
  'roles',
];
export const ADMIN_STATUSES = ['active', 'suspended', 'deactivated', 'deleted'] as const;
export type AdminStatus = (typeof ADMIN_STATUSES)[number];
/** The only tickets a role sees, for roles that work with one kind of person. */
export const TICKETS_OF: Partial<Record<AdminRole, Role>> = { rider_ops: 'rider' };

/** What a person can be stopped from doing, without closing their account. */
export const LIMITS = ['everything', 'ordering', 'cash', 'promotions'] as const;
export type Limit = (typeof LIMITS)[number];
export const LIMIT_LABELS: Record<Limit, string> = {
  everything: 'Signing in',
  ordering: 'Ordering',
  cash: 'Paying in cash',
  promotions: 'Using promo codes',
};

export const PRIORITIES = ['urgent', 'high', 'normal', 'low'] as const;
export type Priority = (typeof PRIORITIES)[number];
export const TICKET_TOPICS = [
  'delivery',
  'payment',
  'refund',
  'quality',
  'account',
  'business_tools',
  'rider_pay',
  'safety',
  'other',
] as const;
export const CASE_KINDS = [
  'customer_report',
  'business_complaint',
  'rider_complaint',
  'fraud',
  'suspicious_payment',
  'disputed_order',
  'abuse',
  'fake_business',
  'unsafe_product',
  'incident',
  'misuse',
] as const;
export const CASE_OUTCOMES = [
  'no_action',
  'warned',
  'restricted',
  'suspended',
  'closed_for_good',
  'refunded',
  'referred',
] as const;

export const CONTACT_CHANNELS = ['call', 'sms', 'whatsapp', 'email', 'visit'] as const;
export const CONTACT_OUTCOMES = [
  'reached',
  'no_answer',
  'call_back',
  'wrong_number',
  'not_interested',
] as const;

/** What a line of the audit log is about, so one person's or shop's history can be found. */
export const SUBJECTS = [
  'customer',
  'business',
  'rider',
  'order',
  'payment',
  'payout',
  'refund',
  'ledger',
  'ticket',
  'case',
  'product',
  'promotion',
  'staff',
  'role',
  'config',
  'message',
  'privacy',
  'country',
  'system',
] as const;
export type Subject = (typeof SUBJECTS)[number];

/** What can need a second person, and what each needs from whoever approves it. */
export const APPROVALS = {
  refund: { label: 'Large refund', power: 'refunds' },
  credit: { label: 'Large goodwill credit', power: 'refunds' },
  return_payment: { label: 'Return of a payment', power: 'refunds' },
  match_payment: { label: 'Matching a large payment', power: 'ledger' },
  reversal: { label: 'Ledger correction', power: 'ledger' },
  payout_answer: { label: 'Answer for an unconfirmed payout', power: 'payouts' },
  config: { label: 'Prices and rates', power: 'prices' },
  commission: { label: 'Commission', power: 'prices' },
  promotion: { label: 'Promotion KIOSK pays for', power: 'ledger' },
  staff_role: { label: 'Administrator role', power: 'staff' },
  staff_invite: { label: 'New super admin', power: 'staff' },
  staff_delete: { label: 'Deleting an administrator', power: 'staff' },
  role_access: { label: 'Permissions of a role', power: 'staff' },
  message: { label: 'Message to many people', power: 'messages' },
  deletion: { label: 'Account deletion', power: 'privacy' },
  data_export: { label: 'Export of someone’s data', power: 'privacy' },
  disclosure: { label: 'Giving an authority someone’s details', power: 'privacy' },
} as const satisfies Record<string, { label: string; power: AdminPower }>;
export type ApprovalKind = keyof typeof APPROVALS;
export const APPROVAL_KINDS = Object.keys(APPROVALS) as [ApprovalKind, ...ApprovalKind[]];

export const AUDIENCES = ['customer', 'business', 'rider'] as const;
export const MESSAGE_KINDS = ['promotion', 'announcement', 'service', 'outage'] as const;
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

export const LICENCE_STATUSES = ['pending', 'approved', 'rejected', 'expired', 'withdrawn'] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];
/** Everything that is written down about goods with a minimum age. Never changed or removed. */
export const RESTRICTED_EVENTS = [
  'order_placed',
  'order_refused',
  'id_checked',
  'not_handed_over',
  'licence_sent',
  'licence_approved',
  'licence_rejected',
  'licence_expired',
  'licence_withdrawn',
  'shop_stopped',
  'shop_restored',
] as const;
export type RestrictedEventKind = (typeof RESTRICTED_EVENTS)[number];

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
  /** Its own staff couldn't deliver it, or nobody came for it. The order ends as cancelled. */
  failed: ['ready', 'on_the_way'],
} as const satisfies Partial<Record<OrderStatus | 'failed', readonly OrderStatus[]>>;
export type BusinessOrderMove = keyof typeof BUSINESS_ORDER_MOVES;

export const FAIL_REASONS = [
  { key: 'no_answer', label: 'Customer not answering' },
  { key: 'bad_address', label: 'Wrong or unclear address' },
  { key: 'refused', label: 'Customer refused the order' },
  { key: 'no_cash', label: 'Customer can’t pay cash' },
  { key: 'unsafe', label: 'Unsafe to deliver' },
  /** The two below are for goods with a minimum age. */
  { key: 'no_id', label: 'No ID, or under age' },
  { key: 'too_late', label: 'Past the hours it may be handed over' },
] as const;
export const FAIL_REASON_KEYS = FAIL_REASONS.map((r) => r.key) as unknown as [string, ...string[]];

/**
 * Things worth a look about orders for other people. A sign, never proof: each has an ordinary explanation, and only a
 * person decides what it means.
 */
export const RISK_KINDS = {
  many_people: {
    label: 'Orders for many different people in a day',
    innocent: 'Someone sending food at a funeral or a wedding, or an office that orders for its staff.',
  },
  too_many: {
    label: 'Reached the daily limit of people',
    innocent: 'A church, a company or a big family that gives out many gifts at once.',
  },
  large_first: {
    label: 'A large first order for someone new',
    innocent: 'A generous gift, or shopping for a parent.',
  },
  failed_before: {
    label: 'Several failed deliveries to other people',
    innocent: 'Relatives with one phone between them, or homes that are hard to find.',
  },
  not_expected: {
    label: 'The recipient said it isn’t for them',
    innocent: 'A surprise, a hidden sender, or one wrong digit in the number.',
  },
  wrong_address: {
    label: 'The recipient said the address is wrong',
    innocent: 'They moved, or the buyer didn’t know the estate well.',
  },
  cant_receive: {
    label: 'The recipient can’t be there',
    innocent: 'They are at work or out of town.',
  },
  late_change: {
    label: 'Delivery details changed after the shop accepted',
    innocent: 'A mistake that somebody noticed late.',
  },
  // The four below are about a rider's position.
  gps_fake: {
    label: 'The rider’s phone sent a made-up position',
    innocent: 'A setting for developers left on, or an app that came with a second-hand phone.',
  },
  gps_jump: {
    label: 'The rider’s position jumped impossibly far',
    innocent: 'Phones lose GPS between tall buildings and indoors.',
  },
  far_pickup: {
    label: 'Collected far from the shop',
    innocent: 'The shop’s pin is in the wrong place, or they met on the road.',
  },
  far_finish: {
    label: 'Finished far from the address',
    innocent: 'The customer met them on the road, or the address pin was wrong.',
  },
} as const;
export type RiskKind = keyof typeof RISK_KINDS;
export const RISK_KIND_KEYS = Object.keys(RISK_KINDS) as [RiskKind, ...RiskKind[]];
/** What a recipient can tell KIOSK from their link. */
export const RECIPIENT_REPORTS = ['not_expected', 'wrong_address', 'cant_receive'] as const;
export type RecipientReport = (typeof RECIPIENT_REPORTS)[number];
export const RISK_OUTCOMES = {
  innocent: 'Nothing wrong',
  watching: 'Keep an eye on it',
  case_opened: 'A case was opened',
} as const;
export const RISK_OUTCOME_KEYS = Object.keys(RISK_OUTCOMES) as [
  keyof typeof RISK_OUTCOMES,
  ...(keyof typeof RISK_OUTCOMES)[],
];
export const RECIPIENT_NOTICES = [
  'sent_to_you',
  'on_the_way',
  'delivered',
  'cancelled',
  'withdrawn',
] as const;
export type RecipientNoticeKind = (typeof RECIPIENT_NOTICES)[number];

export const DOCUMENT_TYPES = [
  'national_id',
  'national_id_back',
  'profile_photo',
  'business_permit',
  'shop_front',
  'driving_licence',
  'insurance',
  'logbook',
] as const;
export type DocumentType = (typeof DOCUMENT_TYPES)[number];
/** What an applicant must send before staff can approve them. A shop may say why it has no permit instead. */
export const REQUIRED_DOCUMENTS = {
  business: ['national_id', 'shop_front', 'business_permit'],
  rider: ['national_id', 'national_id_back', 'profile_photo', 'driving_licence', 'insurance'],
  noMotor: ['national_id', 'national_id_back', 'profile_photo'],
} as const satisfies Record<string, readonly DocumentType[]>;
export const riderDocuments = (vehicle: Vehicle): readonly DocumentType[] =>
  REQUIRED_DOCUMENTS[hasMotor(vehicle) ? 'rider' : 'noMotor'];

// ---- Registration ----

export const APPLICANTS = ['business', 'rider'] as const;
export type Applicant = (typeof APPLICANTS)[number];
/** `registration` is the first one. `change` is new details from someone already approved, checked again. */
export const APPLICATION_KINDS = ['registration', 'change'] as const;
export type ApplicationKind = (typeof APPLICATION_KINDS)[number];
export const APPLICATION_STATUSES = [
  'draft',
  'submitted',
  'pending_review',
  'under_verification',
  'info_required',
  'approved',
  'rejected',
  'suspended',
  'deactivated',
] as const;
export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];
export const APPLICATION_STATUS_LABELS: Record<ApplicationStatus, string> = {
  draft: 'Draft',
  submitted: 'Submitted',
  pending_review: 'Pending review',
  under_verification: 'Under verification',
  info_required: 'Additional information required',
  approved: 'Approved',
  rejected: 'Rejected',
  suspended: 'Suspended',
  deactivated: 'Deactivated',
};
/** The applicant may fill it in and send it. */
export const EDITABLE_APPLICATION = [
  'draft',
  'info_required',
  'rejected',
] as const satisfies ApplicationStatus[];
/** It waits for KIOSK. */
export const WAITING_APPLICATION = [
  'submitted',
  'pending_review',
  'under_verification',
] as const satisfies ApplicationStatus[];
/** What a member of staff says they checked before they approve. All of them, or it isn't approved. */
export const APPLICATION_CHECKS = {
  business: {
    identity: 'The ID number and name match the ID photo',
    shop: 'The shop photo, the place on the map and the address agree',
    permit: 'The permit is in date and for this shop, or none is needed and the reason is good',
    payment: 'The M-Pesa number and the Till or Paybill belong to this business',
  },
  rider: {
    identity: 'The ID number and name match both sides of the ID, and the photo is the same person',
    transport: 'The licence, insurance and registration are in date and match, or none is needed',
    areas: 'The areas they want to work in suit how they travel',
    payment: 'The number they are paid on is theirs',
  },
} as const satisfies Record<Applicant, Record<string, string>>;
