import {
  ADMIN_LIMITS,
  ADMIN_POWER_KEYS,
  ADMIN_SECTIONS,
  ADMIN_STATUSES,
  COUNTRY_CODES,
  DASHBOARDS,
} from '@kiosk/shared-types';
import { z } from 'zod';
import { isoDate, objectId, phoneInput } from './common';
import { paged, pageQuery, reason } from './console';

/** Requests and responses for managing the administration team. */

const int = z.number().int();
/** One of KIOSK's own roles, or one a super admin made. */
export const roleKey = z.string().regex(/^[a-z][a-z0-9_]{1,59}$/, 'Choose a role');
const secret = z.string().regex(/^[\w-]{43}$/, 'This link isn’t complete. Open it again from the message.');
export const newPassword = z.string().min(12, 'Use at least 12 characters').max(200);
const person = {
  name: z.string().trim().min(2, 'Enter their full name').max(80),
  email: z.email('Enter an email address').max(254).toLowerCase(),
  phone: phoneInput.optional(),
};
const countries = z
  .array(z.enum(COUNTRY_CODES))
  .min(1, 'Choose at least one country')
  .max(COUNTRY_CODES.length);

const session = z.object({
  id: objectId,
  since: isoDate,
  until: isoDate,
  seen: isoDate.nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  /** The one asking. */
  current: z.boolean(),
});
const who = z.object({ id: objectId, name: z.string(), email: z.string(), role: z.string() });
const administrator = z.object({
  id: objectId,
  name: z.string(),
  email: z.string(),
  phone: z.string().nullable(),
  role: roleKey,
  roleName: z.string(),
  status: z.enum(ADMIN_STATUSES),
  /** Has signed in with an authenticator at least once. */
  authenticator: z.boolean(),
  lockedUntil: isoDate.nullable(),
  signedIn: z.boolean(),
  lastSignIn: isoDate.nullable(),
  createdAt: isoDate,
  invitedBy: z.string().nullable(),
  countries: z.array(z.enum(COUNTRY_CODES)),
  you: z.boolean(),
  /** What the person asking may do to this account. */
  may: z.object({
    update: z.boolean(),
    suspend: z.boolean(),
    delete: z.boolean(),
    countries: z.boolean(),
  }),
});
export type Administrator = z.output<typeof administrator>;

export const STAFF_SORTS = ['name', 'role', 'status', 'last', 'created'] as const;
export const staffQuery = pageQuery.extend({
  role: roleKey.optional(),
  status: z.enum(ADMIN_STATUSES).optional(),
  sort: z.enum(STAFF_SORTS).default('name'),
  dir: z.enum(['asc', 'desc']).default('asc'),
});
export const adminStaff = paged(administrator);

const signInRow = z.object({
  id: objectId,
  at: isoDate,
  email: z.string(),
  person: objectId.nullable(),
  name: z.string().nullable(),
  ok: z.boolean(),
  reason: z.string().nullable(),
  ip: z.string().nullable(),
  device: z.string().nullable(),
  /** Why it stands out, when it does. It proves nothing by itself. */
  odd: z.string().nullable(),
});
const activityRow = z.object({
  id: objectId,
  at: isoDate,
  actor: z.string(),
  action: z.string(),
  target: z.string(),
  outcome: z.enum(['ok', 'denied', 'failed']),
  reason: z.string().nullable(),
});
export const adminStaffMember = administrator.extend({
  statusNote: z.string().nullable(),
  statusAt: isoDate.nullable(),
  sections: z.array(z.enum(ADMIN_SECTIONS)),
  manage: z.array(z.enum(ADMIN_SECTIONS)),
  powers: z.array(z.enum(ADMIN_POWER_KEYS)),
  sessions: z.array(session),
  signIns: z.array(signInRow),
  /** What they did, and what was done to their account. */
  activity: z.array(activityRow),
  changes: z.array(activityRow),
  waiting: z.array(z.object({ id: objectId, title: z.string() })),
});

export const adminTeam = z.object({
  total: int,
  active: int,
  suspended: int,
  deactivated: int,
  invitations: int,
  /** People, not browsers. */
  signedIn: int,
  waiting: int,
  failedToday: int,
  locked: z.array(who.extend({ until: isoDate })),
  /** Sign-ins that stand out, in the last week. */
  odd: z.array(signInRow),
  roles: z.array(z.object({ role: roleKey, name: z.string(), people: int })),
  recent: z.array(activityRow),
  /** Emails can be sent. When not, links are shown on screen to pass on. */
  email: z.boolean(),
});

export const newStaffBody = z.strictObject({ ...person, role: roleKey, countries: countries.optional() });
/** Shown once to the person who made the account. */
export const newLogin = z.object({ email: z.string(), password: z.string() });
export const staffDetailsBody = z.strictObject({ ...person, phone: person.phone.nullable(), reason });
export const staffRoleBody = z.strictObject({ role: roleKey, reason });
export const staffStatusBody = z.strictObject({
  status: z.enum(['active', 'suspended', 'deactivated']),
  reason,
});
export const staffResetBody = z.strictObject({
  /** They lost their phone too: they scan a new code, and the old key stops working. */
  authenticator: z.boolean().default(false),
  reason,
});
/** A link that lets someone in. The token is there only when no email could carry it. */
export const linkMade = z.object({
  ok: z.literal(true),
  email: z.string(),
  emailed: z.boolean(),
  /** For the page that opens it: /join or /reset, then # and the token. */
  link: z.object({ page: z.enum(['join', 'reset']), token: z.string() }).nullable(),
  problem: z.string().nullable(),
  expiresAt: isoDate,
});
/** The same, or the request a second person has to approve first. */
export const inviteMade = z.object({ ok: z.literal(true), waiting: objectId }).or(linkMade);

export const INVITE_VIEWS = ['pending', 'expired', 'accepted', 'revoked'] as const;
export const adminInvitations = paged(
  z.object({
    id: objectId,
    name: z.string(),
    email: z.string(),
    role: roleKey,
    roleName: z.string(),
    status: z.enum(INVITE_VIEWS),
    invitedBy: z.string(),
    createdAt: isoDate,
    sentAt: isoDate,
    sent: int,
    expiresAt: isoDate,
    person: objectId.nullable(),
    /** Whether the person asking may renew or cancel it. */
    may: z.boolean(),
  }),
).extend({ email: z.boolean() });

export const adminSessionList = paged(session.extend({ person: who, may: z.boolean() }));
export const signInQuery = pageQuery.extend({ person: objectId.optional() });
export const adminSignInList = paged(signInRow);

// ---- Roles ----

export const accessBody = {
  sections: z.array(z.enum(ADMIN_SECTIONS)).max(ADMIN_SECTIONS.length),
  /** Left out, it may change whatever it may open, as before the two were apart. */
  manage: z.array(z.enum(ADMIN_SECTIONS)).max(ADMIN_SECTIONS.length).optional(),
  powers: z.array(z.enum(ADMIN_POWER_KEYS)).max(ADMIN_POWER_KEYS.length),
  /** What it can't do anywhere. Left out, it stays as it is. */
  without: z.array(z.enum(ADMIN_LIMITS)).max(ADMIN_LIMITS.length).optional(),
};
export const roleAccessBody = z.strictObject({ ...accessBody, reason });
const roleName = z.string().trim().min(3, 'Use at least 3 letters').max(40);
export const newRoleBody = z.strictObject({
  name: roleName,
  note: z.string().trim().max(160).default(''),
  dashboard: z.enum(DASHBOARDS).default('viewer'),
  ...accessBody,
  reason,
});
export const renameRoleBody = z.strictObject({
  name: roleName,
  note: z.string().trim().max(160).default(''),
  dashboard: z.enum(DASHBOARDS).optional(),
});
/** Every role, for filters and forms. `may`: the person asking can give it to someone. */
export const roleChoices = z.object({
  roles: z.array(z.object({ role: roleKey, name: z.string(), note: z.string(), may: z.boolean() })),
});
export type RoleChoice = z.output<typeof roleChoices>['roles'][number];
export const roleMade = z.object({ ok: z.literal(true), role: roleKey });
export const adminPermissions = z.object({
  roles: z.array(
    z.object({
      role: roleKey,
      name: z.string(),
      note: z.string(),
      builtIn: z.boolean(),
      dashboard: z.enum(DASHBOARDS),
      without: z.array(z.enum(ADMIN_LIMITS)),
      sections: z.array(z.enum(ADMIN_SECTIONS)),
      manage: z.array(z.enum(ADMIN_SECTIONS)),
      powers: z.array(z.enum(ADMIN_POWER_KEYS)),
      /** The most it can be given. */
      mostSections: z.array(z.enum(ADMIN_SECTIONS)),
      mostManage: z.array(z.enum(ADMIN_SECTIONS)),
      mostPowers: z.array(z.enum(ADMIN_POWER_KEYS)),
      people: int,
      changed: z.object({ by: z.string(), at: isoDate, reason: z.string() }).nullable(),
      waiting: z.boolean(),
    }),
  ),
});
export type AdminRoleInfo = z.output<typeof adminPermissions>['roles'][number];

// ---- Joining, and getting back in. Nobody is signed in for these. ----

export const linkBody = z.strictObject({ token: secret });
export const joinInfo = z.object({
  name: z.string(),
  email: z.string(),
  roleName: z.string(),
  invitedBy: z.string(),
  expiresAt: isoDate,
});
export const joinBody = linkBody.extend({ password: newPassword });
/** The authenticator key to scan. Null when there is nothing to scan. */
export const keyResponse = z.object({
  email: z.string(),
  key: z.string().nullable(),
  url: z.string().nullable(),
});
export const resetInfo = z.object({
  email: z.string(),
  /** Their authenticator still works, so the reset needs a code from it as well. */
  code: z.boolean(),
  authenticator: z.boolean(),
});
export const resetBody = joinBody.extend({
  code: z
    .string()
    .regex(/^\d{6}$/, 'The 6 digits your authenticator shows')
    .optional(),
});
export const forgotBody = z.strictObject({ email: z.email().max(254).toLowerCase() });
/** Null when the key in use is still fresh. */
export const refreshAdminResponse = z.object({ token: z.string().nullable(), expiresAt: isoDate.nullable() });
export const myDetailsBody = z.strictObject({ name: person.name, phone: person.phone.nullable() });
