import { z } from 'zod';
import {
  ADMIN_SECTIONS,
  APPROVAL_KINDS,
  AUDIENCES,
  CASE_KINDS,
  CASE_OUTCOMES,
  CONTACT_CHANNELS,
  CONTACT_OUTCOMES,
  LANGUAGE_CODES,
  LIMITS,
  MESSAGE_KINDS,
  ORDER_STATUSES,
  PRIORITIES,
  RISK_KIND_KEYS,
  RISK_OUTCOME_KEYS,
  SUBJECTS,
  TICKET_TOPICS,
} from '@kiosk/shared-types';
import { CONFIG_KEYS } from '../config';
import { categoryKey, estate, isoDate, money, objectId } from './common';
import { pageQuery, paged, reason } from './console';

/** Requests and responses for the parts of the console that watch over the others. */

const link = z.object({ kind: z.enum(SUBJECTS), id: z.string() });
const int = z.number().int();

// ---- Two people ----

export const adminRequests = paged(
  z.object({
    id: objectId,
    kind: z.enum(APPROVAL_KINDS),
    title: z.string(),
    detail: z.string(),
    amount: money.nullable(),
    reason: z.string(),
    subject: link.nullable(),
    askedBy: z.string(),
    askedAt: isoDate,
    status: z.enum(['waiting', 'approved', 'refused', 'withdrawn', 'expired', 'failed']),
    decidedBy: z.string().nullable(),
    decidedAt: isoDate.nullable(),
    note: z.string().nullable(),
    /** Agreed to, but the work was cut off before it finished. */
    cutOff: z.boolean(),
    expiresAt: isoDate,
    mine: z.boolean(),
    /** Why this person can't decide it, or null when they can. */
    whyNot: z.string().nullable(),
  }),
).extend({ waiting: int });
export const decideRequestBody = z.strictObject({ approve: z.boolean(), note: reason });

// ---- Private details ----

export const revealBody = z.strictObject({
  /** `recipient` takes the order's id, `application` its own. */
  kind: z.enum(['customer', 'business', 'rider', 'recipient', 'application']),
  id: objectId,
  reason,
});
export const revealResponse = z.object({
  fields: z.array(z.object({ label: z.string(), value: z.string() })),
});

// ---- Audit ----

export const auditQuery = pageQuery.extend({
  kind: z.enum(SUBJECTS).optional(),
  id: z.string().max(60).optional(),
  actor: z.string().trim().max(254).optional(),
  from: isoDate.optional(),
  to: isoDate.optional(),
});
export const adminAudit = paged(
  z.object({
    id: objectId,
    at: isoDate,
    actor: z.string(),
    role: z.string().nullable(),
    action: z.string(),
    target: z.string(),
    outcome: z.enum(['ok', 'denied', 'failed']),
    reason: z.string().nullable(),
    ip: z.string().nullable(),
    device: z.string().nullable(),
    subject: link.nullable(),
    before: z.unknown(),
    after: z.unknown(),
    approvalId: objectId.nullable(),
    sensitive: z.boolean(),
  }),
);
/** Who has been doing what, over the last 30 days. */
export const adminActivity = z.object({
  staff: z.array(
    z.object({
      email: z.string(),
      actions: int,
      refused: int,
      private: int,
      last: isoDate,
    }),
  ),
});

// ---- Privacy ----

export const adminPrivacy = paged(
  z.object({
    id: objectId,
    kind: z.enum(['deletion', 'export']),
    accountId: objectId,
    name: z.string(),
    received: z.string(),
    status: z.enum(['open', 'ready', 'done', 'refused']),
    openedBy: z.string(),
    note: z.string().nullable(),
    at: isoDate,
    dueAt: isoDate,
    readyUntil: isoDate.nullable(),
    doneAt: isoDate.nullable(),
    waiting: z.boolean(),
  }),
).extend({
  consent: z.object({ yes: int, no: int, never: int }),
  /** How long each kind of record is kept, read from the program itself. */
  kept: z.array(z.object({ what: z.string(), days: int })),
  deleted: z.object({ waiting: int, finished: int }),
  /** When old records were removed, and when they will be next. */
  purges: z.object({
    last: z.array(z.object({ at: isoDate, accounts: int, expired: int })),
    next: isoDate.nullable(),
  }),
  /** What authorities were given. Newest first. */
  disclosures: z.array(
    z.object({
      id: objectId,
      at: isoDate,
      receivedOn: isoDate,
      askedBy: z.string(),
      authority: z.string(),
      accountId: objectId.nullable(),
      disclosed: z.string(),
      told: z.enum(['yes', 'not_yet', 'not_allowed']),
      toldNote: z.string(),
      by: z.string(),
      approvedBy: z.string(),
    }),
  ),
});
export const privacyBody = z.strictObject({
  kind: z.enum(['deletion', 'export']),
  accountId: objectId,
  /** How they asked, and how you know it was them. */
  received: reason,
});
export const privacyActBody = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('carry_out'), reason }),
  z.strictObject({ action: z.literal('refuse'), reason }),
]);

export const disclosureBody = z.strictObject({
  accountId: objectId.optional(),
  askedBy: z.string().trim().min(3).max(200),
  authority: z.string().trim().min(3).max(300),
  receivedOn: isoDate,
  disclosed: z.string().trim().min(3).max(1000),
  told: z.enum(['yes', 'not_yet', 'not_allowed']),
  toldNote: reason,
});

// ---- Search ----

export const searchQuery = z.strictObject({ q: z.string().trim().min(2).max(80) });
export const searchResponse = z.object({
  results: z.array(
    z.object({
      kind: z.enum(['customer', 'business', 'rider', 'order', 'payment', 'case', 'product']),
      id: z.string(),
      title: z.string(),
      detail: z.string(),
      status: z.string().nullable(),
    }),
  ),
});

// ---- Pulse ----

const metric = z.object({
  key: z.string(),
  label: z.string(),
  money: z.boolean(),
  now: int,
  /** At the same time of day. Null when it can't be known for the past. */
  yesterday: int.nullable(),
  weekAverage: z.number().nullable(),
  lastWeek: int.nullable(),
  lastMonth: int.nullable(),
  /** All of yesterday, up to midnight. The last day that can't change its mind. */
  closed: int.nullable(),
  /** Monday until now, and the same stretch of the week before. */
  week: int.nullable(),
  weekBefore: int.nullable(),
  /** Between which two figures it usually is by this time of day. Null until there are two weeks to go by. */
  usual: z.object({ from: int, to: int }).nullable(),
  /** Whether more of it is good news. */
  good: z.enum(['up', 'down', 'neither']),
  section: z.enum(ADMIN_SECTIONS),
  help: z.string(),
});
export type PulseMetric = z.infer<typeof metric>;
export const adminPulse = z.object({
  at: isoDate,
  /** Hours ahead of UTC on the clock every figure is cut by. */
  utcOffset: z.number(),
  metrics: z.array(metric),
  /** What this person keeps at the top. */
  pins: z.array(z.string()),
  byHour: z.array(z.object({ hour: int, today: int, lastWeek: int })),
  alerts: z.array(
    z.object({
      level: z.enum(['critical', 'warning']),
      title: z.string(),
      detail: z.string(),
      section: z.enum(ADMIN_SECTIONS),
      /** The records themselves, when there are few enough to list. */
      records: z.array(link.extend({ label: z.string() })),
      since: isoDate,
    }),
  ),
  attention: z.array(z.object({ title: z.string(), detail: z.string(), section: z.enum(ADMIN_SECTIONS) })),
});
export type AdminPulse = z.infer<typeof adminPulse>;
export const MOST_PINS = 5;
export const pinsBody = z.strictObject({ keys: z.array(z.string().max(30)).max(MOST_PINS) });
export const adminFeed = z.object({
  events: z.array(
    z.object({ at: isoDate, kind: z.enum(SUBJECTS), id: z.string(), text: z.string(), detail: z.string() }),
  ),
});

// ---- Growth ----

export const growthQuery = z.strictObject({ weeks: z.coerce.number().int().min(4).max(26).default(12) });
const rate = z.number().nullable();
export const adminGrowth = z.object({
  weeks: int,
  /** `since` is the day the meaning last changed. Figures from before it aren't comparable with ones after. */
  definitions: z.array(z.object({ name: z.string(), meaning: z.string(), since: z.iso.date() })),
  /** Of everyone who joined in the period, how many got this far, and the middle number of days it took. */
  funnel: z.array(z.object({ step: z.string(), people: int, days: z.number().nullable() })),
  sources: z.array(z.object({ source: z.string(), joined: int, ordered: int, again: int })),
  byWeek: z.array(
    z.object({
      week: z.string(),
      newCustomers: int,
      orders: int,
      buyers: int,
      firstOrders: int,
      gmv: money,
      averageOrder: money,
      newBusinesses: int,
      sellingBusinesses: int,
      newRiders: int,
      workingRiders: int,
    }),
  ),
  /** People grouped by the week they joined. `kept[n]` is how many ordered n weeks later. */
  cohorts: z.array(z.object({ week: z.string(), size: int, activated: int, kept: z.array(int) })),
  totals: z.object({
    activated: rate,
    activatedOf: int,
    repeat: rate,
    repeatOf: int,
    ordersEach: z.number().nullable(),
    businessActivated: rate,
    businessActivatedOf: int,
    businessKept: rate,
    businessKeptOf: int,
    riderActive: rate,
    riderActiveOf: int,
  }),
  referrals: z.object({ invited: int, rewarded: int, held: int, spent: money }),
  promotions: z.array(
    z.object({ name: z.string(), uses: int, cost: money, sales: money, newCustomers: int }),
  ),
  categories: z.array(z.object({ category: categoryKey, orders: int, gmv: money, revenue: money })),
  places: z.array(z.object({ estate: z.string(), orders: int, buyers: int, gmv: money })),
  /** Each in its own money. They are never added together. */
  countries: z.array(
    z.object({ country: z.string(), currency: z.string(), orders: int, gmv: money, revenue: int }),
  ),
});
export type AdminGrowth = z.infer<typeof adminGrowth>;

// ---- Support ----

export const adminTicket = z.object({
  id: objectId,
  kind: z.enum(['support', 'dispute', 'safety', 'appeal']),
  message: z.string(),
  status: z.enum(['open', 'resolved']),
  stage: z.enum(['open', 'pending', 'escalated']),
  priority: z.enum(PRIORITIES),
  topic: z.enum(TICKET_TOPICS).nullable(),
  outcome: z.string().nullable(),
  owner: z.object({ id: objectId, name: z.string() }).nullable(),
  at: isoDate,
  firstReplyAt: isoDate.nullable(),
  resolvedAt: isoDate.nullable(),
  reopened: int,
  person: z.object({
    accountId: objectId,
    name: z.string(),
    phone: z.string(),
    role: z.string(),
    since: isoDate.nullable(),
    orders: int,
    tickets: int,
    limits: z.array(z.enum(LIMITS)),
    /** Where they are signed in now, newest first. */
    devices: z.array(z.object({ device: z.string(), app: z.string().nullable(), lastUsed: isoDate })),
    /** Their business or rider record, when they wrote as one. */
    record: link.nullable(),
  }),
  order: z
    .object({
      id: objectId,
      number: z.string(),
      status: z.enum(ORDER_STATUSES),
      total: money,
      business: z.object({ id: objectId, name: z.string() }),
      riderId: objectId.nullable(),
      payment: z.string(),
    })
    .nullable(),
  caseId: objectId.nullable(),
  events: z.array(z.object({ kind: z.string(), text: z.string(), by: z.string(), at: isoDate })),
  staff: z.array(z.object({ id: objectId, name: z.string() })),
});
export const adminSupportTimes = z.object({
  days: int,
  answered: int,
  /** Minutes. The middle one, so one ticket left for a week doesn't hide the rest. */
  firstReply: z.number().nullable(),
  resolved: int,
  resolution: z.number().nullable(),
  open: int,
  oldest: isoDate.nullable(),
  reopened: int,
  byPerson: z.array(z.object({ name: z.string(), open: int, resolved: int })),
  /** What people write about: these 30 days and the 30 before. */
  topics: z.array(z.object({ topic: z.string(), now: int, before: int })),
  channels: z.array(z.object({ name: z.string(), on: z.boolean(), detail: z.string() })),
});

// ---- Trust and safety ----

const evidence = { linkKind: z.enum(SUBJECTS).optional(), linkId: z.string().trim().max(60).optional() };
export const caseBody = z.strictObject({
  kind: z.enum(CASE_KINDS),
  title: z.string().trim().min(3).max(120),
  summary: z.string().trim().min(3).max(1000),
  subjectKind: z.enum(['customer', 'business', 'rider', 'product', 'order', 'payment']),
  subjectId: objectId,
  priority: z.enum(PRIORITIES).default('normal'),
  ticketId: objectId.optional(),
});
export const caseActBody = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('note'), text: z.string().trim().min(3).max(1000) }),
  z.strictObject({ action: z.literal('evidence'), text: z.string().trim().min(3).max(1000), ...evidence }),
  z.strictObject({ action: z.literal('assign'), to: objectId }),
  z.strictObject({ action: z.literal('status'), status: z.enum(['investigating', 'escalated']), reason }),
  z.strictObject({ action: z.literal('close'), outcome: z.enum(CASE_OUTCOMES), reason }),
  z.strictObject({ action: z.literal('reopen'), reason }),
]);
const caseRow = z.object({
  id: objectId,
  number: z.string(),
  kind: z.enum(CASE_KINDS),
  title: z.string(),
  subject: link.extend({ name: z.string() }),
  priority: z.enum(PRIORITIES),
  status: z.enum(['open', 'investigating', 'escalated', 'closed']),
  owner: z.string().nullable(),
  at: isoDate,
});
export const adminCases = paged(caseRow).extend({
  open: int,
  /** Patterns worth a look. Never proof, and nothing is done to anyone because of one. */
  signals: z.array(
    z.object({
      what: z.string(),
      detail: z.string(),
      kind: z.enum(CASE_KINDS),
      subject: link.extend({ name: z.string() }),
      count: int,
    }),
  ),
});
export const adminCase = caseRow.extend({
  summary: z.string(),
  openedBy: z.string(),
  outcome: z.enum(CASE_OUTCOMES).nullable(),
  decision: z.string().nullable(),
  closedBy: z.string().nullable(),
  closedAt: isoDate.nullable(),
  order: z.object({ id: objectId, number: z.string() }).nullable(),
  ticketId: objectId.nullable(),
  events: z.array(
    z.object({ kind: z.string(), text: z.string(), link: link.nullable(), by: z.string(), at: isoDate }),
  ),
  others: z.array(caseRow),
  staff: z.array(z.object({ id: objectId, name: z.string() })),
});
export const limitsBody = z.strictObject({
  limits: z.array(z.enum(LIMITS)).max(LIMITS.length),
  /** Empty means until staff lift it. */
  until: isoDate.optional(),
  reason,
  caseId: objectId.optional(),
});

// ---- Customer record ----

export const adminCustomer = z.object({
  id: objectId,
  name: z.string(),
  phone: z.string(),
  email: z.string().nullable(),
  verified: z.boolean(),
  country: z.string(),
  language: z.string(),
  joined: isoDate,
  lastSeen: isoDate.nullable(),
  deleted: z.boolean(),
  credit: money,
  points: int,
  referralCode: z.string().nullable(),
  limits: z.array(z.enum(LIMITS)),
  limitsUntil: isoDate.nullable(),
  limitsReason: z.string().nullable(),
  roles: z.array(
    z.object({
      role: z.string(),
      status: z.string(),
      businessId: objectId.nullable(),
      riderId: objectId.nullable(),
    }),
  ),
  /** The neighbourhood only. */
  addresses: z.array(z.object({ label: z.string(), estate: z.string() })),
  devices: z.array(
    z.object({ device: z.string(), app: z.string().nullable(), signedIn: isoDate, lastUsed: isoDate }),
  ),
  totals: z.object({
    orders: int,
    delivered: int,
    cancelled: int,
    failed: int,
    spent: money,
    refunded: money,
  }),
  orders: z.array(
    z.object({
      id: objectId,
      number: z.string(),
      at: isoDate,
      business: z.string(),
      total: money,
      status: z.enum(ORDER_STATUSES),
    }),
  ),
  payments: z.array(
    z.object({
      id: objectId,
      at: isoDate,
      method: z.string(),
      amount: money,
      status: z.string(),
      receipt: z.string().nullable(),
      order: z.string().nullable(),
    }),
  ),
  refunds: z.array(
    z.object({ id: objectId, at: isoDate, amount: money, reason: z.string(), status: z.string() }),
  ),
  tickets: z.array(
    z.object({ id: objectId, at: isoDate, kind: z.string(), message: z.string(), status: z.string() }),
  ),
  cases: z.array(caseRow),
  promotions: z.array(z.object({ code: z.string(), uses: int, saved: money })),
  referrals: z.array(
    z.object({ at: isoDate, direction: z.enum(['invited', 'was_invited']), status: z.string() }),
  ),
  creditMoves: z.array(z.object({ at: isoDate, amount: int, kind: z.string() })),
  consents: z.array(z.object({ kind: z.string(), given: z.boolean(), source: z.string(), at: isoDate })),
  /** From joining to a second order. A step without a time hasn't happened. */
  trail: z.array(z.object({ step: z.string(), at: isoDate.nullable() })),
  /** Everything that happened, in one list, newest first. */
  timeline: z.array(
    z.object({ at: isoDate, what: z.string(), detail: z.string(), link: link.nullable(), by: z.string() }),
  ),
  messages: z.object({ sent: int, last: isoDate.nullable() }),
});

const ticketLine = z.object({
  id: objectId,
  at: isoDate,
  kind: z.string(),
  message: z.string(),
  status: z.string(),
});
const payoutLine = z.object({
  id: objectId,
  at: isoDate,
  net: money,
  status: z.string(),
  receipt: z.string().nullable(),
});
/** The rest of what KIOSK knows about a business: people, trade, trouble and money. */
export const adminBusinessRecord = z.object({
  branches: z.array(z.object({ id: objectId, name: z.string(), estate: z.string(), status: z.string() })),
  staff: z.array(z.object({ name: z.string(), phone: z.string(), role: z.string(), active: z.boolean() })),
  products: z.object({ all: int, available: int, out: int, hidden: int }),
  /** The last 30 days. */
  month: z.object({
    orders: int,
    delivered: int,
    declined: int,
    cancelled: int,
    sales: money,
    commission: money,
  }),
  lastOrder: isoDate.nullable(),
  featuredUntil: isoDate.nullable(),
  orders: z.array(
    z.object({ id: objectId, number: z.string(), at: isoDate, total: money, status: z.enum(ORDER_STATUSES) }),
  ),
  /** Empty for roles that can’t open payouts. */
  payouts: z.array(payoutLine),
  tickets: z.array(ticketLine),
  cases: z.array(caseRow),
});
export const adminRiderRecord = z.object({
  month: z.object({ trips: int, delivered: int, failed: int, earned: money, hoursOnline: z.number() }),
  /** Newest first. Kept for 180 days. */
  shifts: z.array(z.object({ status: z.string(), at: isoDate })),
  failures: z.array(z.object({ orderId: objectId, number: z.string(), at: isoDate, why: z.string() })),
  payouts: z.array(payoutLine),
  cash: z.array(z.object({ at: isoDate, amount: z.number().int(), what: z.string() })),
  hasEmergencyContact: z.boolean(),
  tickets: z.array(ticketLine),
  cases: z.array(caseRow),
});
export const featureBody = z.strictObject({ until: isoDate.nullable(), reason });
export const historyQuery = z.object({ kind: z.enum(SUBJECTS), id: z.string().min(1).max(60) });
/** What staff did to one record. Addresses and before-and-after values stay on the Audit page. */
export const adminHistory = z.object({
  rows: z.array(
    z.object({
      at: isoDate,
      actor: z.string(),
      action: z.string(),
      outcome: z.string(),
      reason: z.string().nullable(),
    }),
  ),
});
export const consentBody = z.strictObject({ marketing: z.boolean() });

// ---- Messages ----

const words = z.strictObject({
  title: z.string().trim().min(3).max(60),
  body: z.string().trim().min(3).max(160),
});
const texts = z.partialRecord(z.enum(LANGUAGE_CODES), words);
export const audience = z.strictObject({
  to: z.enum(AUDIENCES),
  estates: z.array(estate).max(200).default([]),
  categories: z.array(categoryKey).max(100).default([]),
  activity: z.enum(['any', 'new', 'active', 'quiet']).default('any'),
});
export const messageBody = z.strictObject({
  kind: z.enum(MESSAGE_KINDS),
  audience,
  texts,
  /** Also by SMS, to people without notifications. It costs money for each one. */
  sms: z.boolean().default(false),
});
const reach = z.object({
  /** People it would go to, after everyone below is left out. */
  people: int,
  push: int,
  sms: int,
  nowhere: int,
  noConsent: int,
  tooMany: int,
  limited: int,
  needsSecond: z.boolean(),
  quietUntil: isoDate.nullable(),
});
export const messagePreview = reach;
export const sendMessageBody = z.strictObject({
  /** The number the sender was shown. Refused if it has changed. */
  people: int.min(1),
  at: isoDate.optional(),
  reason,
});
export const messageRow = z.object({
  id: objectId,
  kind: z.enum(MESSAGE_KINDS),
  audience,
  texts,
  sms: z.boolean(),
  status: z.enum(['draft', 'waiting', 'scheduled', 'sending', 'sent', 'cancelled']),
  agreed: int.nullable(),
  by: z.string(),
  at: isoDate,
  scheduledFor: isoDate.nullable(),
  finishedAt: isoDate.nullable(),
  testedAt: isoDate.nullable(),
  copies: z.object({ push: int, sms: int, nowhere: int, failed: int, sending: int }),
});
export const adminMessage = messageRow.extend({ reach: reach.nullable() });
export const adminMessages = paged(messageRow).extend({
  templates: z.array(z.object({ id: objectId, name: z.string(), kind: z.enum(MESSAGE_KINDS), texts })),
  channels: z.array(z.object({ name: z.string(), on: z.boolean(), detail: z.string() })),
  suppressed: z.object({ optedOut: int, neverAsked: int }),
  limits: z.object({ promotionsPerWeek: int, quietFrom: z.string(), quietTo: z.string(), messageOver: int }),
  languages: z.array(z.object({ code: z.enum(LANGUAGE_CODES), name: z.string() })),
});
export const templateBody = z.strictObject({
  name: z.string().trim().min(3).max(60),
  kind: z.enum(MESSAGE_KINDS),
  texts,
});
export const madeResponse = z.object({ ok: z.literal(true), id: objectId });
export const testMessageBody = z.strictObject({ phone: z.string().trim().min(9).max(16) });

// ---- Configuration ----

export const draftBody = z.strictObject({
  key: z.enum(CONFIG_KEYS).exclude(['catalog']),
  value: z.record(z.string(), z.unknown()),
  effectiveFrom: isoDate.optional(),
  reason: z.string().trim().max(200).default(''),
});
export const previewBody = z.strictObject({
  value: z.record(z.string(), z.unknown()),
  effectiveFrom: isoDate.optional(),
});
export const previewResponse = z.object({
  changes: z.array(z.object({ what: z.string(), before: z.string(), after: z.string() })),
  losing: z.array(z.string()),
  needsSecond: z.boolean(),
});
export const restoreBody = z.strictObject({
  version: objectId,
  note: reason,
  acceptLoss: z.boolean().optional(),
});

// ---- System ----

export const adminSystem = z.object({
  version: z.string().nullable(),
  upSince: isoDate,
  database: z.object({
    ok: z.boolean(),
    ms: z.number(),
    bytes: int,
    connections: int,
    maxConnections: int,
    tables: z.array(z.object({ name: z.string(), rows: int, bytes: int })),
  }),
  files: z.object({ count: int, bytes: int }),
  /** This running copy of the API, over its last minutes. */
  answers: z.object({
    minutes: int,
    requests: int,
    errors: int,
    refused: int,
    half: z.number().nullable(),
    slowest: z.number().nullable(),
    routes: z.array(z.object({ route: z.string(), requests: int, errors: int, p95: z.number() })),
  }),
  waiting: z.array(
    z.object({ name: z.string(), count: int, oldest: isoDate.nullable(), detail: z.string() }),
  ),
  jobs: z.array(z.object({ key: z.string(), name: z.string(), detail: z.string() })),
  releases: z.array(z.object({ version: z.string(), at: isoDate })),
  backups: z.object({ last: isoDate.nullable(), restored: isoDate.nullable(), late: z.boolean() }),
  costs: z.array(z.object({ month: z.string(), what: z.string(), amount: money })),
  /** Recorded costs of a month divided by the customers who got an order in it. */
  costEach: z.array(z.object({ month: z.string(), total: money, customers: int, each: int.nullable() })),
  notWatched: z.array(z.object({ name: z.string(), why: z.string() })),
});
export const jobResponse = z.object({ ok: z.literal(true), detail: z.string() });

// ---- Contact with one person ----

export const contactBody = z.strictObject({
  kind: z.enum(['customer', 'business', 'rider']),
  id: objectId,
  channel: z.enum(CONTACT_CHANNELS),
  outcome: z.enum(CONTACT_OUTCOMES),
  note: z.string().trim().min(3).max(500),
});
export const contactsQuery = z.object({ kind: z.enum(['customer', 'business', 'rider']), id: objectId });
export const adminContacts = z.object({
  rows: z.array(
    z.object({ at: isoDate, by: z.string(), channel: z.string(), outcome: z.string(), note: z.string() }),
  ),
});

// ---- How orders are moving ----

export const adminFlow = z.object({
  /** Orders not finished yet, by the step they are at. */
  states: z.array(
    z.object({
      status: z.enum(ORDER_STATUSES),
      orders: int,
      /** Minutes at this step. The middle one. */
      middle: z.number(),
      oldest: z.number(),
      /** After this many minutes an order counts as stuck. */
      limit: int,
      stuck: int,
    }),
  ),
  stuck: z.array(
    z.object({
      id: objectId,
      number: z.string(),
      status: z.enum(ORDER_STATUSES),
      minutes: int,
      business: link.extend({ name: z.string() }),
    }),
  ),
  days: int,
  /** Why orders ended early in those days. */
  ended: z.object({
    orders: int,
    reasons: z.array(z.object({ how: z.string(), reason: z.string(), orders: int })),
  }),
  /** Shops and riders far from the middle one, counting only those with enough orders to say anything. */
  outliers: z.array(
    z.object({
      subject: link.extend({ name: z.string() }),
      what: z.string(),
      value: z.number(),
      middle: z.number(),
      unit: z.enum(['pct', 'minutes']),
      of: int,
    }),
  ),
  least: int,
});

// ---- Records that share something ----

export const adminLinks = z.object({
  links: z.array(
    z.object({
      what: z.string(),
      /** Partly hidden where it is private. */
      shared: z.string(),
      innocent: z.string(),
      records: z.array(link.extend({ name: z.string(), detail: z.string() })),
    }),
  ),
});

// ---- Orders for other people ----

export const adminRisks = z.object({
  days: z.number().int(),
  counts: z.object({
    orders: z.number().int(),
    gifts: z.number().int(),
    delivered: z.number().int(),
    failed: z.number().int(),
    changed: z.number().int(),
    waiting: z.number().int(),
  }),
  events: z.array(
    z.object({
      id: objectId,
      kind: z.enum(RISK_KIND_KEYS),
      at: isoDate,
      detail: z.string(),
      customer: z.object({ id: objectId, name: z.string() }),
      order: z.object({ id: objectId, number: z.string() }).nullable(),
      outcome: z.enum(RISK_OUTCOME_KEYS).nullable(),
      note: z.string().nullable(),
      reviewedBy: z.string().nullable(),
    }),
  ),
  /** Buyers and numbers far from what is usual. */
  patterns: z.array(
    z.object({
      what: z.string(),
      detail: z.string(),
      innocent: z.string(),
      customers: z.array(z.object({ id: objectId, name: z.string() })),
    }),
  ),
});
export const risksQuery = z.strictObject({ view: z.enum(['open', 'all']).default('open') });
export const reviewRiskBody = z.strictObject({ outcome: z.enum(RISK_OUTCOME_KEYS), reason });
/** The way to the door, never the person or their number: those only the buyer can change, with a code. */
export const correctAddressBody = z.strictObject({
  landmark: z.string().trim().min(3).max(160),
  street: z.string().trim().max(120).default(''),
  building: z.string().trim().max(120).default(''),
  house: z.string().trim().max(60).default(''),
  directions: z.string().trim().max(300).default(''),
  reason,
});
