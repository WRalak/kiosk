import { APP } from '@kiosk/api-client/config';
import type { Me } from '@kiosk/validation';
import type { Href } from 'expo-router';
import { useSession } from '.';

/** Where this person stands with the business or rider app. The server checks the same on every request. */
export const grantOf = (me: Me | null) => me?.roles.find((r) => r.role === APP);

/** The first page of the business or rider app for someone signed in. */
export const workPage = (me: Me | null): Href => {
  const grant = grantOf(me);
  return grant?.status === 'approved' ? '/home' : grant ? '/status' : '/apply';
};
export const afterSignIn = () => workPage(useSession.getState().me);

/** Where a page behind sign-in and approval sends someone who lacks either, or null if they may see it. */
export function useWorkGate(): Href | null {
  const { signedIn, me } = useSession();
  if (!signedIn) return '/';
  return grantOf(me)?.status === 'approved' ? null : '/status';
}
