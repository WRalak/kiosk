import {
  ADMIN_LIMITS,
  ADMIN_POWER_KEYS,
  ADMIN_SECTIONS,
  ADMIN_STATUSES,
  APPROVAL_KINDS,
  COUNTRY_CODES,
  DASHBOARDS,
  HOME_COUNTRY,
  SUBJECTS,
} from '@kiosk/shared-types';
import { sql } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  uniqueIndex,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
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

/** Every role there is: KIOSK's own, which the migration added, and those super admins make. What each may do is in `role_access`. */
export const adminRoles = pgTable(
  'admin_roles',
  {
    id: recordId(),
    key: text().notNull().unique(),
    name: text().notNull(),
    note: text().notNull().default(''),
    /** Which dashboard opens after signing in. What is on it still depends on what the role may see. */
    dashboard: text({ enum: DASHBOARDS }).notNull().default('viewer'),
    builtIn: boolean().notNull().default(false),
    /** Nobody can be given it any more. Kept, because history names it. */
    retiredAt: when(),
    by: text().notNull(),
    ...stamps,
  },
  (t) => [
    ...rules('admin_roles', t, {
      key_shape: sql`key ~ '^[a-z][a-z0-9_]{1,59}$'`,
      ours_stay: sql`not (built_in and retired_at is not null)`,
    }),
    uniqueIndex('admin_roles_name')
      .on(sql`lower(${t.name})`)
      .where(sql`${t.retiredAt} is null`),
  ],
);
export const AdminRoleRow = model(adminRoles);

export const adminUsers = pgTable(
  'admin_users',
  {
    id: recordId(),
    email: lowercase().notNull().unique(),
    name: text().notNull(),
    /** For calling them about their account. Only people who look after staff see it. */
    phone: text(),
    role: ref(() => adminRoles.key).notNull(),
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
    /** Who brought them in. Unlike `madeBy`, it never changes. */
    invitedBy: text().references((): AnyPgColumn => adminUsers.id),
    /** What every check reads. The database keeps it in step with `status`, which says why. */
    active: boolean().notNull().default(true),
    status: text({ enum: ADMIN_STATUSES }).notNull().default('active'),
    statusAt: when(),
    statusNote: text(),
    lastSignInAt: when(),
    /** The figures they keep at the top of Pulse. */
    pins: words(),
    /** How they arranged their dashboard. It only sorts and hides, and never shows anything their role can't. */
    layout: jsonb().$type<{ order: string[]; hidden: string[] }>(),
    ...stamps,
  },
  (t) => [
    ...rules('admin_users', t, { active_is_status: sql`active = (status = 'active')` }),
    index().on(t.role),
  ],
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
    agent: text(),
    seenAt: when(),
    /** The key is changed as it is used. The one before works for a moment longer, for requests already on their way. */
    changedAt: when(),
    previousHash: text(),
    previousUntil: when(),
    ...stamps,
  },
  (t) => [index().on(t.adminUserId), index().on(t.previousHash)],
);
export const AdminSession = model(adminSessions, { expires: ['expiresAt', 0] });

/** Someone asked to join. Only a hash of the link is kept, and each link works once. */
export const adminInvitations = pgTable(
  'admin_invitations',
  {
    id: recordId(),
    email: lowercase().notNull(),
    name: text().notNull(),
    phone: text(),
    role: ref(() => adminRoles.key).notNull(),
    countries: text({ enum: COUNTRY_CODES }).array().notNull(),
    tokenHash: text().notNull().unique(),
    expiresAt: when().notNull(),
    status: text({ enum: ['pending', 'accepted', 'revoked'] })
      .notNull()
      .default('pending'),
    invitedBy: ref(() => adminUsers.id).notNull(),
    /** The link was on a colleague's screen, so the two of them count as one for approvals. */
    shownTo: ref(() => adminUsers.id),
    sent: integer().notNull().default(1),
    sentAt: when().notNull(),
    acceptedAt: when(),
    adminUserId: ref(() => adminUsers.id),
    ...stamps,
  },
  (t) => [
    ...rules('admin_invitations', t),
    uniqueIndex('admin_invitations_one_open')
      .on(t.email)
      .where(sql`${t.status} = 'pending'`),
    index().on(t.createdAt.desc()),
  ],
);
export const AdminInvitation = model(adminInvitations, { hidden: ['tokenHash'] });

/** A link for choosing a new password. It works once. */
export const adminResets = pgTable(
  'admin_resets',
  {
    id: recordId(),
    adminUserId: ref(() => adminUsers.id).notNull(),
    tokenHash: text().notNull().unique(),
    expiresAt: when().notNull(),
    usedAt: when(),
    /** They lost their phone too, so they scan a new key. Never from "Forgot password". */
    authenticator: boolean().notNull().default(false),
    /** Empty when they asked for it themselves. */
    askedBy: ref(() => adminUsers.id),
    shownTo: ref(() => adminUsers.id),
    ...stamps,
  },
  (t) => [index().on(t.adminUserId)],
);
export const AdminReset = model(adminResets, { hidden: ['tokenHash'], expires: ['expiresAt', 30 * 86_400] });

/** Every try at signing in, good or bad. */
export const adminSignIns = pgTable(
  'admin_sign_ins',
  {
    id: recordId(),
    /** Empty when nobody has that email. */
    adminUserId: ref(() => adminUsers.id),
    email: lowercase().notNull(),
    ok: boolean().notNull(),
    reason: text(),
    ip: text(),
    agent: text(),
    /** Why it stands out: a new address, or right after several wrong tries. */
    odd: text(),
    at: when()
      .notNull()
      .$defaultFn(() => new Date()),
  },
  (t) => [
    ...rules('admin_sign_ins', t),
    index().on(t.at.desc()),
    index().on(t.adminUserId, t.at.desc()),
    index().on(t.email, t.at.desc()),
  ],
);
export const AdminSignIn = model(adminSignIns, { appendOnly: 'Sign-in history' });

/** What a role may do, from the moment the row was added. The newest row for a role is in force. */
export const roleAccess = pgTable(
  'role_access',
  {
    id: recordId(),
    role: ref(() => adminRoles.key).notNull(),
    /** What it may look at. */
    sections: text({ enum: ADMIN_SECTIONS }).array().notNull(),
    /** What it may change there. Empty in rows from before the two were apart, when opening allowed both. */
    manage: text({ enum: ADMIN_SECTIONS }).array(),
    powers: text({ enum: ADMIN_POWER_KEYS }).array().notNull(),
    /** What it may not do anywhere, though it may change things: make, edit or delete. */
    without: text({ enum: ADMIN_LIMITS }).array().notNull().default(sql.raw(`'{}'::text[]`)),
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
    /** The account and the sign-in it came from. Empty for anything done without one, and for old entries. */
    actorId: text(),
    sessionId: text(),
    action: text().notNull(),
    target: text().notNull(),
    ip: text(),
    /** The browser, as it describes itself. */
    agent: text(),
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
