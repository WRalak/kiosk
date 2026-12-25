import { GRANT_STATUSES, LANGUAGE_CODES, LIMITS, ROLES, STAFF_ROLES } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text, unique, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { country, money, recordId, ref, rules, stamps, together, when, words } from '../database/columns';
import { model, type Doc } from '../database/model';
import { adminUsers } from './admin';
import { businesses, riders } from './marketplace';

export const accounts = pgTable(
  'accounts',
  {
    id: recordId(),
    country: country(),
    /** With the country's prefix, such as 254712345678. Replaced by a tombstone when the account is deleted, which frees the number. */
    phone: text().notNull().unique(),
    name: text().notNull().default(''),
    email: text(),
    /** For messages KIOSK sends. The app keeps its own choice. */
    language: text({ enum: LANGUAGE_CODES }).notNull().default('en'),
    /** KIOSK credit in shillings, for orders only. `creditMoves` explains every change. */
    credit: money().notNull().default(0),
    referralCode: text().unique(),
    /** For a session that isn't tied to one app. */
    activeRole: text({ enum: ROLES }).notNull().default('customer'),
    /** What staff have stopped this person doing, and until when. Without an end, until staff lift it. */
    limits: text({ enum: LIMITS })
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    limitsUntil: when(),
    limitsReason: text(),
    'deletion.requestedAt': when(),
    'deletion.purgeAfter': when(),
    'deletion.purgedAt': when().$type<Date | undefined>(),
    ...stamps,
  },
  (t) => [
    ...rules('accounts', t, { deletion: together(t['deletion.requestedAt'], t['deletion.purgeAfter']) }),
    index()
      .on(t['deletion.purgeAfter'])
      .where(sql`${t['deletion.purgeAfter']} is not null`),
  ],
);
export const Account = model(accounts);
export type AccountDoc = Doc<typeof accounts>;

export const roleGrants = pgTable(
  'role_grants',
  {
    id: recordId(),
    country: country(),
    accountId: ref(() => accounts.id).notNull(),
    role: text({ enum: ROLES }).notNull(),
    status: text({ enum: GRANT_STATUSES }).notNull(),
    businessId: ref((): AnyPgColumn => businesses.id),
    staffRole: text({ enum: STAFF_ROLES }),
    riderId: ref((): AnyPgColumn => riders.id),
    note: text(),
    decidedBy: ref((): AnyPgColumn => adminUsers.id),
    decidedAt: when(),
    ...stamps,
  },
  (t) => [
    ...rules('role_grants', t),
    unique().on(t.accountId, t.role),
    index().on(t.role, t.status, t.updatedAt),
    index().on(t.businessId),
    index().on(t.riderId),
  ],
);
export const RoleGrant = model(roleGrants);
export type RoleGrantDoc = Doc<typeof roleGrants>;

export const otpCodes = pgTable('otp_codes', {
  id: recordId(),
  phone: text().notNull().unique(),
  codeHash: text().notNull(),
  attempts: integer().notNull().default(0),
  expiresAt: when().notNull(),
  lastSentAt: when().notNull(),
  ...stamps,
});
export const OtpCode = model(otpCodes, { expires: ['expiresAt', 0] });

export const sessions = pgTable(
  'sessions',
  {
    id: recordId(),
    /** The access key now in use. It stops at `accessExpiresAt`; the session itself at `expiresAt`. */
    tokenHash: text().notNull().unique(),
    accessExpiresAt: when().notNull(),
    refreshHash: text().notNull().unique(),
    /** The refresh key that made the current pair, still good until the pair is used: the answer may be lost. */
    parentHash: text(),
    used: boolean().notNull().default(false),
    /** Refresh keys that must never be seen again. One coming back means somebody copied it. */
    spent: words(),
    accountId: ref(() => accounts.id).notNull(),
    activeRole: text({ enum: ROLES }).notNull(),
    /** The app it was started in. Its role is then `activeRole`, and can't be changed. */
    app: text({ enum: ROLES }),
    expiresAt: when().notNull(),
    device: text(),
    /** This app's address for notifications on this phone, so signing out here stops them here. */
    pushToken: text(),
    ...stamps,
  },
  (t) => [
    ...rules('sessions', t),
    index().on(t.accountId),
    index().on(t.parentHash),
    index().using('gin', t.spent),
    index().on(t.expiresAt),
  ],
);
export const Session = model(sessions, { expires: ['expiresAt', 0] });
export type SessionDoc = Doc<typeof sessions>;

/**
 * What happened when people signed in, kept to spot abuse. Numbers, devices and addresses are stored only as
 * keyed hashes, and each row is deleted when it runs out.
 */
export const signInEvents = pgTable(
  'sign_in_events',
  {
    id: recordId(),
    kind: text({ enum: ['sent', 'verified', 'wrong_code', 'refused'] }).notNull(),
    phoneHash: text().notNull(),
    /** A random id the app makes for itself. Missing on the website. */
    deviceHash: text(),
    ipHash: text().notNull(),
    reason: text(),
    at: when().notNull(),
    expiresAt: when().notNull(),
  },
  (t) => [
    ...rules('sign_in_events', t),
    index().on(t.phoneHash, t.at.desc()),
    index().on(t.deviceHash, t.at.desc()),
    index().on(t.ipHash, t.at.desc()),
    index().on(t.kind, t.at.desc()),
    index().on(t.expiresAt),
  ],
);
export const SignInEvent = model(signInEvents, { expires: ['expiresAt', 0] });

/** Counters shared by every API server, so limits hold however many are running. */
export const rateLimits = pgTable(
  'rate_limits',
  {
    id: recordId(),
    key: text().notNull().unique(),
    count: integer().notNull(),
    expiresAt: when().notNull(),
  },
  (t) => [index().on(t.expiresAt)],
);
export const RateLimit = model(rateLimits, { expires: ['expiresAt', 0] });
