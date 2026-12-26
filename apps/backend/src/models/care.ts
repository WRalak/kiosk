import type { AUDIENCES } from '@kiosk/shared-types';
import {
  CASE_KINDS,
  CASE_OUTCOMES,
  CONTACT_CHANNELS,
  CONTACT_OUTCOMES,
  MESSAGE_KINDS,
  PRIORITIES,
  SUBJECTS,
  type Language,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text, unique } from 'drizzle-orm/pg-core';
import { anything, country, created, recordId, ref, rules, stamps, when } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers, approvals } from './admin';
import { accounts } from './identity';
import { orders } from './marketplace';
import { tickets } from './payments';

const at = () =>
  when()
    .notNull()
    .$defaultFn(() => new Date());

/** What was said and done about a ticket, in order. Notes are for staff only. */
export const ticketEvents = pgTable(
  'ticket_events',
  {
    id: recordId(),
    ticketId: ref(() => tickets.id).notNull(),
    kind: text({
      enum: [
        'reply',
        'note',
        'assigned',
        'priority',
        'topic',
        'stage',
        'dispute',
        'resolved',
        'reopened',
        // From the person themself.
        'message',
        'evidence',
        // KIOSK asked somebody else for their side.
        'asked',
      ],
    }).notNull(),
    text: text().notNull(),
    by: text().notNull(),
    at: at(),
  },
  (t) => [...rules('ticket_events', t), index().on(t.ticketId, t.at)],
);
export const TicketEvent = model(ticketEvents, { appendOnly: 'Ticket history' });

/** An investigation: what may have happened, the evidence, and what was decided. */
export const cases = pgTable(
  'cases',
  {
    id: recordId(),
    country: country(),
    number: text().notNull().unique(),
    kind: text({ enum: CASE_KINDS }).notNull(),
    title: text().notNull(),
    summary: text().notNull(),
    /** Who or what it is about. */
    subjectKind: text({ enum: SUBJECTS }).notNull(),
    subjectId: text().notNull(),
    orderId: ref(() => orders.id),
    ticketId: ref(() => tickets.id),
    priority: text({ enum: PRIORITIES }).notNull().default('normal'),
    status: text({ enum: ['open', 'investigating', 'escalated', 'closed'] })
      .notNull()
      .default('open'),
    ownerId: ref(() => adminUsers.id),
    openedBy: text().notNull(),
    outcome: text({ enum: CASE_OUTCOMES }),
    decision: text(),
    closedBy: text(),
    closedAt: when(),
    ...stamps,
  },
  (t) => [
    ...rules('cases', t, { closed: sql`(status = 'closed') = (outcome is not null)` }),
    index().on(t.status, t.createdAt.desc()),
    index().on(t.subjectKind, t.subjectId),
    index().on(t.orderId),
  ],
);
export const Case = model(cases);
export type CaseDoc = Doc<typeof cases>;

export const caseEvents = pgTable(
  'case_events',
  {
    id: recordId(),
    caseId: ref(() => cases.id).notNull(),
    kind: text({
      enum: ['opened', 'note', 'evidence', 'assigned', 'status', 'restriction', 'decision', 'reopened'],
    }).notNull(),
    text: text().notNull(),
    /** A record in KIOSK that shows it, such as an order or a payment. */
    linkKind: text({ enum: SUBJECTS }),
    linkId: text(),
    by: text().notNull(),
    at: at(),
  },
  (t) => [...rules('case_events', t), index().on(t.caseId, t.at)],
);
export const CaseEvent = model(caseEvents, { appendOnly: 'Case history' });

/** Every yes and no someone gave. The newest for a kind is what counts; with none, the answer is no. */
export const consents = pgTable(
  'consents',
  {
    id: recordId(),
    accountId: ref(() => accounts.id).notNull(),
    kind: text({ enum: ['marketing'] }).notNull(),
    given: boolean().notNull(),
    source: text().notNull(),
    at: at(),
  },
  (t) => [...rules('consents', t), index().on(t.accountId, t.kind, t.at.desc())],
);
export const Consent = model(consents, { appendOnly: 'Consent history' });

/** Someone asked KIOSK, outside the app, to delete their account or give them their data. */
export const privacyRequests = pgTable(
  'privacy_requests',
  {
    id: recordId(),
    country: country(),
    kind: text({ enum: ['deletion', 'export'] }).notNull(),
    accountId: ref(() => accounts.id).notNull(),
    /** How they asked, and how staff know it was them. */
    received: text().notNull(),
    status: text({ enum: ['open', 'ready', 'done', 'refused'] })
      .notNull()
      .default('open'),
    openedBy: text().notNull(),
    note: text(),
    approvalId: ref(() => approvals.id),
    dueAt: when().notNull(),
    /** An approved export can be downloaded until then. */
    readyUntil: when(),
    doneAt: when(),
    ...stamps,
  },
  (t) => [...rules('privacy_requests', t), index().on(t.status, t.dueAt), index().on(t.accountId)],
);
export const PrivacyRequest = model(privacyRequests);

/** Staff called or wrote to someone. Kept for two years, so nobody is called twice about the same thing. */
export const contacts = pgTable(
  'contacts',
  {
    id: recordId(),
    country: country(),
    /** The person: a customer, a shop's owner or a rider. */
    accountId: ref(() => accounts.id).notNull(),
    subjectKind: text({ enum: ['customer', 'business', 'rider'] }).notNull(),
    subjectId: text().notNull(),
    channel: text({ enum: CONTACT_CHANNELS }).notNull(),
    outcome: text({ enum: CONTACT_OUTCOMES }).notNull(),
    note: text().notNull(),
    by: text().notNull(),
    at: at(),
  },
  (t) => [
    ...rules('contacts', t),
    index().on(t.subjectKind, t.subjectId, t.at.desc()),
    index().on(t.accountId, t.at.desc()),
  ],
);
export const Contact = model(contacts, { expires: ['at', 730 * 86_400] });

/** What KIOSK gave an authority, and on what grounds. Written once a second person has agreed. */
export const disclosures = pgTable(
  'disclosures',
  {
    id: recordId(),
    country: country(),
    accountId: ref(() => accounts.id),
    askedBy: text().notNull(),
    /** The order, warrant or section of law it rests on. */
    authority: text().notNull(),
    receivedOn: when().notNull(),
    disclosed: text().notNull(),
    /** Whether the person was told, and if not, why not. */
    told: text({ enum: ['yes', 'not_yet', 'not_allowed'] }).notNull(),
    toldNote: text().notNull(),
    by: text().notNull(),
    approvalId: ref(() => approvals.id).notNull(),
    at: at(),
  },
  (t) => [...rules('disclosures', t), index().on(t.at.desc()), index().on(t.accountId)],
);
export const Disclosure = model(disclosures, { appendOnly: 'Disclosure history' });

/** Each time records past their date were removed. */
export const purges = pgTable(
  'purges',
  {
    id: recordId(),
    accounts: integer().notNull(),
    expired: integer().notNull(),
    at: at(),
  },
  (t) => [...rules('purges', t), index().on(t.at.desc())],
);
export const Purge = model(purges, { expires: ['at', 400 * 86_400] });

export interface Audience {
  to: (typeof AUDIENCES)[number];
  estates: string[];
  categories: string[];
  /** Customers only: new in 30 days, ordered in 30 days, or ordered before but not in 60. */
  activity: 'any' | 'new' | 'active' | 'quiet';
}
export type Texts = Partial<Record<Language, { title: string; body: string }>>;

export const messageTemplates = pgTable(
  'message_templates',
  {
    id: recordId(),
    name: text().notNull().unique(),
    kind: text({ enum: MESSAGE_KINDS }).notNull(),
    texts: jsonb().$type<Texts>().notNull(),
    by: text().notNull(),
    ...stamps,
  },
  (t) => rules('message_templates', t),
);
export const MessageTemplate = model(messageTemplates);

/** One message to many people. */
export const broadcasts = pgTable(
  'broadcasts',
  {
    id: recordId(),
    country: country(),
    kind: text({ enum: MESSAGE_KINDS }).notNull(),
    audience: jsonb().$type<Audience>().notNull(),
    texts: jsonb().$type<Texts>().notNull(),
    /** Whether people without notifications get an SMS, which costs money. */
    sms: boolean().notNull().default(false),
    status: text({ enum: ['draft', 'waiting', 'scheduled', 'sending', 'sent', 'cancelled'] })
      .notNull()
      .default('draft'),
    /** How many people the sender was shown, and agreed to. */
    agreed: integer(),
    scheduledFor: when(),
    /** Someone has seen it arrive on a phone. It can't be sent to anyone else before that. */
    testedAt: when(),
    startedAt: when(),
    finishedAt: when(),
    by: text().notNull(),
    ...stamps,
  },
  (t) => [
    ...rules('broadcasts', t, { counted: sql`status in ('draft', 'cancelled') or agreed is not null` }),
    index().on(t.status, t.scheduledFor),
    index().on(t.createdAt.desc()),
  ],
);
export const Broadcast = model(broadcasts);
export type BroadcastDoc = Doc<typeof broadcasts>;

/** One person's copy. Written before it is sent, so a restart never sends it twice. */
export const broadcastCopies = pgTable(
  'broadcast_copies',
  {
    id: recordId(),
    broadcastId: ref(() => broadcasts.id).notNull(),
    accountId: ref(() => accounts.id).notNull(),
    promotion: boolean().notNull(),
    status: text({ enum: ['sending', 'push', 'sms', 'nowhere', 'failed'] })
      .notNull()
      .default('sending'),
    ...created,
  },
  (t) => [
    ...rules('broadcast_copies', t),
    unique().on(t.broadcastId, t.accountId),
    index().on(t.accountId, t.createdAt.desc()),
  ],
);
export type BroadcastCopyDoc = Doc<typeof broadcastCopies>;
export const BroadcastCopy = model(broadcastCopies, { expires: ['createdAt', 180 * 86_400] });

/** A change to rates that someone is still working on. */
export const configDrafts = pgTable(
  'config_drafts',
  {
    id: recordId(),
    country: country(),
    key: text().notNull(),
    value: anything().notNull(),
    effectiveFrom: when(),
    reason: text().notNull().default(''),
    by: text().notNull(),
    ...stamps,
  },
  (t) => [...rules('config_drafts', t), index().on(t.key)],
);
export const ConfigDraft = model(configDrafts);
