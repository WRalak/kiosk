import {
  ADMIN_POWER_KEYS,
  ADMIN_ROLES,
  ADMIN_SECTIONS,
  APPROVAL_KINDS,
  COUNTRY_CODES,
  HOME_COUNTRY,
  SUBJECTS,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import { boolean, index, integer, pgTable, text } from 'drizzle-orm/pg-core';
import {
  anything,
  country,
  lowercase,
  money,
  recordId,
  ref,
  rules,
  stamps,
  when,
  words,
} from '../database/columns';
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
    /** Until then their password alone shows a key on the sign-in page. Empty once they have signed in. */
    setUpUntil: when(),
    failedAttempts: integer().notNull().default(0),
    lockedUntil: when(),
    /** Who last set up their sign-in. The two can't be the two people for one approval. */
    madeBy: text(),
    active: boolean().notNull().default(true),
    /** The figures they keep at the top of Pulse. */
    pins: words(),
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
    /** Shown to whoever looks after staff, so a sign-in nobody recognises stands out. */
    ip: text(),
    ...stamps,
  },
  (t) => [index().on(t.adminUserId)],
);
export const AdminSession = model(adminSessions, { expires: ['expiresAt', 0] });

/** What a role may do, from the moment the row was added. The newest row for a role is in force. */
export const roleAccess = pgTable(
  'role_access',
  {
    id: recordId(),
    role: text({ enum: ADMIN_ROLES }).notNull(),
    sections: text({ enum: ADMIN_SECTIONS }).array().notNull(),
    powers: text({ enum: ADMIN_POWER_KEYS }).array().notNull(),
    by: text().notNull(),
    reason: text().notNull(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [...rules('role_access', t), index().on(t.role, t.at.desc())],
);
export const RoleAccess = model(roleAccess, { appendOnly: 'Permissions history' });

/** Something one person asked for that needs another to agree. `input` is run exactly as it was asked for. */
export const approvals = pgTable(
  'approvals',
  {
    id: recordId(),
    country: country(),
    kind: text({ enum: APPROVAL_KINDS }).notNull(),
    title: text().notNull(),
    detail: text().notNull().default(''),
    amount: money(),
    input: anything().notNull(),
    subjectKind: text({ enum: SUBJECTS }),
    subjectId: text(),
    reason: text().notNull(),
    askedBy: ref(() => adminUsers.id).notNull(),
    status: text({ enum: ['waiting', 'approved', 'refused', 'withdrawn', 'expired', 'failed'] })
      .notNull()
      .default('waiting'),
    decidedBy: ref(() => adminUsers.id),
    decidedAt: when(),
    note: text(),
    /** When the work it allowed was finished. Approved without this means it was cut off and needs a look. */
    doneAt: when(),
    expiresAt: when().notNull(),
    ...stamps,
  },
  (t) => [
    ...rules('approvals', t, {
      // The database agrees: nobody approves their own.
      two_people: sql`status <> 'approved' or decided_by <> asked_by`,
    }),
    index().on(t.status, t.createdAt.desc()),
    index().on(t.askedBy),
  ],
);
export const Approval = model(approvals);
export type ApprovalDoc = Doc<typeof approvals>;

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
    reason: text(),
    /** What it was about, so the history of one person, shop or order can be found. */
    subjectKind: text({ enum: SUBJECTS }),
    subjectId: text(),
    before: anything(),
    after: anything(),
    approvalId: ref(() => approvals.id),
    /** Someone's private details were seen. */
    sensitive: boolean().notNull().default(false),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    ...rules('audit_logs', t),
    index().on(t.at.desc()),
    index().on(t.actor, t.at.desc()),
    index().on(t.subjectKind, t.subjectId, t.at.desc()),
    index('audit_logs_sensitive')
      .on(t.at.desc())
      .where(sql`${t.sensitive}`),
  ],
);
export const AuditLog = model(auditLogs, { appendOnly: 'The audit log' });
