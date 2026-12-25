import {
  ADMIN_ACCESS,
  ADMIN_POWER_KEYS,
  ADMIN_POWERS,
  ADMIN_SECTIONS,
  OWNER_ONLY,
  ROLE_LIMITS,
  VIEW_ONLY_SECTIONS,
  isBuiltIn,
  ADMIN_LIMITS,
  DASHBOARD_OF,
  LIMITED_POWERS,
  type AdminLimit,
  type AdminPower,
  type AdminRole,
  type AdminSection,
  type Dashboard,
} from '@kiosk/shared-types';
import type { Tx } from '../db';
import { ApiError } from '../http/errors';
import { AdminRoleRow, RoleAccess } from '../models/admin';

export interface Access {
  /** What may be looked at. */
  sections: readonly AdminSection[];
  /** What may be changed there. Always some of `sections`. */
  manage: readonly AdminSection[];
  powers: readonly AdminPower[];
  /** What this role can't do anywhere, though it may change things: make, edit or delete. */
  without: readonly AdminLimit[];
}
const NOTHING: Access = { sections: [], manage: [], powers: [], without: [] };

/** What a role had before anyone changed it. A role someone made has nothing until it is given something. */
export const startingAccess = (role: string): Access =>
  isBuiltIn(role)
    ? {
        sections: ADMIN_ACCESS[role],
        manage: ADMIN_ACCESS[role],
        powers: ADMIN_POWER_KEYS.filter((p) => (ADMIN_POWERS[p] as readonly string[]).includes(role)),
        without: [],
      }
    : NOTHING;

/** The most a role can be given. */
export const mostOf = (role: string): Access => {
  if (role === 'super_admin')
    return { sections: ADMIN_SECTIONS, manage: ADMIN_SECTIONS, powers: ADMIN_POWER_KEYS, without: [] };
  const only = isBuiltIn(role) ? ROLE_LIMITS[role] : undefined;
  return only
    ? { sections: only, manage: [], powers: LIMITED_POWERS[role as AdminRole] ?? [], without: [] }
    : {
        sections: ADMIN_SECTIONS,
        manage: ADMIN_SECTIONS.filter((s) => !VIEW_ONLY_SECTIONS.includes(s)),
        powers: ADMIN_POWER_KEYS.filter((p) => !OWNER_ONLY.includes(p)),
        without: [],
      };
};
/** Takes out what this role may never have, however it got there, and changing what can't be opened. */
const within = (role: string, access: Access): Access => {
  const most = mostOf(role);
  const sections = most.sections.filter((s) => access.sections.includes(s));
  return {
    sections,
    manage: most.manage.filter((s) => access.manage.includes(s) && sections.includes(s)),
    powers: most.powers.filter((p) => access.powers.includes(p)),
    without: ADMIN_LIMITS.filter((x) => access.without.includes(x)),
  };
};

/**
 * What a role may do now. Read on every request, so a change takes effect at once. A super admin always has
 * everything: otherwise a mistake here could lock everyone out.
 */
export async function accessOf(role: string): Promise<Access> {
  if (role === 'super_admin') return mostOf(role);
  const latest = await RoleAccess.findOne({ role }).sort({ at: -1, id: -1 });
  return within(
    role,
    latest ? { ...latest, manage: latest.manage ?? latest.sections } : startingAccess(role),
  );
}

/** Whether one set of permissions has nothing the other lacks. */
export const isWithin = (less: Access, more: Access) =>
  less.sections.every((s) => more.sections.includes(s)) &&
  less.manage.every((s) => more.manage.includes(s)) &&
  less.powers.every((p) => more.powers.includes(p)) &&
  // Nobody gives away the making, editing or deleting that they can't do themselves.
  (more.without.every((x) => less.without.includes(x)) || (!less.manage.length && !less.powers.length));

/** The access as asked for, or a refusal when this role may never have part of it. */
export function checkAccess(role: string, wanted: Access): Access {
  if (role === 'super_admin')
    throw new ApiError(409, 'ALWAYS_EVERYTHING', 'A super admin always has every permission.');
  const allowed = within(role, wanted);
  if (!isWithin(wanted, allowed))
    throw new ApiError(
      409,
      'NOT_FOR_THIS_ROLE',
      'This role can’t be given one of those permissions. Nobody can change a part they can’t open.',
    );
  return allowed;
}

export async function setAccess(
  role: string,
  wanted: Access,
  by: string,
  reason: string,
  session: Tx,
): Promise<Access> {
  const allowed = checkAccess(role, wanted);
  await RoleAccess.create(
    [
      {
        role,
        sections: [...allowed.sections],
        manage: [...allowed.manage],
        powers: [...allowed.powers],
        without: [...allowed.without],
        by,
        reason,
      },
    ],
    { session },
  );
  return allowed;
}

/** The name people know a role by. */
export async function roleNames(): Promise<(role: string) => string> {
  const all = await AdminRoleRow.find();
  return (role) => all.find((r) => r.key === role)?.name ?? role;
}
/** A role someone can be given, or a refusal. */
export async function liveRole(key: string) {
  const role = await AdminRoleRow.findOne({ key, retiredAt: { $exists: false } });
  if (!role) throw new ApiError(400, 'NO_SUCH_ROLE', 'Choose one of the roles on the list.');
  return role;
}

/** The dashboard a role opens. */
export async function dashboardOf(role: string): Promise<Dashboard> {
  if (isBuiltIn(role)) return DASHBOARD_OF[role];
  return (await AdminRoleRow.findOne({ key: role }))?.dashboard ?? 'viewer';
}
