import { ROLES, type Role } from '@kiosk/shared-types';

/**
 * Where a notification may lead: a plain page inside one of the three roles, or the privacy page. Anything
 * else, such as another site or a page with extra settings in its address, opens nothing.
 */
export function pushTarget(path: unknown): { path: string; role: Role | null } | null {
  if (typeof path !== 'string') return null;
  if (path === '/privacy') return { path, role: null };
  const [, first] = /^\/([a-z]+)((?:\/[a-z0-9-]+){0,3})$/.exec(path) ?? [];
  const role = ROLES.find((r) => r === first);
  return role ? { path, role } : null;
}
