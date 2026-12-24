import { ADMIN_ROLES, COUNTRY_CODES, HOME_COUNTRY } from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import { country, lowercase, recordId, ref, rules, stamps, when } from '../database/columns';
import { model, type Doc } from '../database/model';

export const adminUsers = pgTable(
  'admin_users',
  {
    id: recordId(),
    email: lowercase().notNull().unique(),
    name: text().notNull(),
    role: text({ enum: ADMIN_ROLES }).notNull(),
    /** The countries they may work in. A super admin may work in all of them. */
    countries: text({ enum: COUNTRY_CODES })
      .array()
      .notNull()
      .default(sql.raw(`'{${HOME_COUNTRY}}'::text[]`)),
    passwordHash: text().notNull(),
    /** AES-256-GCM, never plain text. */
    totpSecret: text().notNull(),
    /** The last authenticator time step used, so a code can't be used twice. */
    lastTotpStep: integer().notNull().default(0),
    failedAttempts: integer().notNull().default(0),
    lockedUntil: when(),
    active: boolean().notNull().default(true),
    ...stamps,
  },
  (t) => rules('admin_users', t),
);
export const AdminUser = model(adminUsers, { hidden: ['passwordHash', 'totpSecret'] });
export type AdminUserDoc = Doc<typeof adminUsers>;

export const adminSessions = pgTable(
  'admin_sessions',
  {
    id: recordId(),
    tokenHash: text().notNull().unique(),
    adminUserId: ref(() => adminUsers.id).notNull(),
    expiresAt: when().notNull(),
    ...stamps,
  },
  (t) => [index().on(t.adminUserId)],
);
export const AdminSession = model(adminSessions, { expires: ['expiresAt', 0] });

/** Everything staff did, and what they were refused. */
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: recordId(),
    country: country(),
    actor: text().notNull(),
    actorRole: text(),
    action: text().notNull(),
    target: text().notNull(),
    ip: text(),
    outcome: text({ enum: ['ok', 'denied', 'failed'] }).notNull(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [...rules('audit_logs', t), index().on(t.at.desc()), index().on(t.actor, t.at.desc())],
);
export const AuditLog = model(auditLogs, { appendOnly: 'The audit log' });
