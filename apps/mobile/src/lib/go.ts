import { meResponse, type Me, type Role } from '@kiosk/shared';
import type { Href } from 'expo-router';
import { useSession } from '@/stores/session';
import { api } from './api';
import { forgetRole } from './query';

export const HOME: Record<Role, Href> = {
  customer: '/customer/home',
  business: '/business',
  rider: '/rider',
};
export const homeFor = (me: Me | null): Href => HOME[me?.activeRole ?? 'customer'];

/** Asks the server to change role, drops the old role's data, and says which screen to open. */
export async function switchRole(role: Role): Promise<Href> {
  const { me, setMe, lastScreen } = useSession.getState();
  const from = me?.activeRole;
  const next = await api('POST', '/v1/me/role', meResponse, { role });
  setMe(next);
  if (from && from !== role) forgetRole(from);
  return (lastScreen[role] as Href | undefined) ?? HOME[role];
}

/** Where to go once someone has signed in and has a name. */
export async function afterSignIn(): Promise<Href> {
  const { me, intent, returnTo, set } = useSession.getState();
  set({ returnTo: null, intent: 'customer' });
  if (returnTo) {
    if (me?.activeRole !== 'customer') await switchRole('customer');
    return returnTo as Href;
  }
  if (intent !== 'customer' && !me?.roles.some((r) => r.role === intent && r.status === 'approved'))
    return '/roles';
  return homeFor(me);
}
