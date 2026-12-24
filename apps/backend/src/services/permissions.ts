import {
  ADMIN_ACCESS,
  ADMIN_POWER_KEYS,
  ADMIN_POWERS,
  ADMIN_SECTIONS,
  OWNER_ONLY,
  ROLE_LIMITS,
  type AdminPower,
  type AdminRole,
  type AdminSection,
} from '@kiosk/shared-types';
import type { Tx } from '../db';
import { ApiError } from '../http/errors';
import { RoleAccess } from '../models/admin';

export interface Access {
  sections: readonly AdminSection[];
  powers: readonly AdminPower[];
}

/** What a role had before anyone changed it. */
export const startingAccess = (role: AdminRole): Access => ({
  sections: ADMIN_ACCESS[role],
  powers: ADMIN_POWER_KEYS.filter((p) => (ADMIN_POWERS[p] as readonly AdminRole[]).includes(role)),
});

/** Takes out what this role may never have, however it got there. */
const within = (role: AdminRole, access: Access): Access => {
  const most = ROLE_LIMITS[role];
  return {
    sections: ADMIN_SECTIONS.filter((s) => access.sections.includes(s) && (!most || most.includes(s))),
    powers: most ? [] : ADMIN_POWER_KEYS.filter((p) => access.powers.includes(p) && !OWNER_ONLY.includes(p)),
  };
};

/**
 * What a role may do now. Read on every request, so a change takes effect at once. A super admin always has
 * everything: otherwise a mistake here could lock everyone out.
 */
export async function accessOf(role: AdminRole): Promise<Access> {
  if (role === 'super_admin') return { sections: ADMIN_SECTIONS, powers: ADMIN_POWER_KEYS };
  const latest = await RoleAccess.findOne({ role }).sort({ at: -1, id: -1 });
  return within(role, latest ?? startingAccess(role));
}

/** The access as asked for, or a refusal when this role may never have part of it. */
export function checkAccess(role: AdminRole, wanted: Access): Access {
  if (role === 'super_admin')
    throw new ApiError(409, 'ALWAYS_EVERYTHING', 'A super admin always has every permission.');
  const allowed = within(role, wanted);
  if (
    allowed.sections.length !== new Set(wanted.sections).size ||
    allowed.powers.length !== new Set(wanted.powers).size
  )
    throw new ApiError(409, 'NOT_FOR_THIS_ROLE', 'This role can’t be given one of those permissions.');
  return allowed;
}

export async function setAccess(
  role: AdminRole,
  wanted: Access,
  by: string,
  reason: string,
  session: Tx,
): Promise<Access> {
  const allowed = checkAccess(role, wanted);
  await RoleAccess.create(
    [{ role, sections: [...allowed.sections], powers: [...allowed.powers], by, reason }],
    { session },
  );
  return allowed;
}
