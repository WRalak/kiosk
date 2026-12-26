import type { Role } from '@kiosk/shared-types';

/**
 * Where a notification may lead: a plain page of this app, or the privacy page. The server writes the app's name
 * in front ("/business/order/…"). Anything else, such as another app's page, another site or a page with extra
 * settings in its address, opens nothing.
 */
export function pushTarget(app: Role, path: unknown): string | null {
  if (path === '/privacy') return path;
  const [, first, rest] =
    (typeof path === 'string' && /^\/([a-z]+)((?:\/[a-z0-9-]+){0,3})$/.exec(path)) || [];
  return first === app ? rest || '/home' : null;
}

/** New work for a shop or a rider: what the app itself rings for while it is open. */
export const isWork = (path: unknown): boolean =>
  typeof path === 'string' && /^\/(business\/order\/|rider\/jobs$)/.test(path);
