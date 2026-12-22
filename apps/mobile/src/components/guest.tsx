import { usePathname, useRouter } from 'expo-router';
import { useSession } from '@/stores/session';

/** Starts signing in, and comes back here (or to `to`) afterwards. */
export function useSignIn(to?: string) {
  const router = useRouter();
  const path = usePathname();
  const set = useSession((s) => s.set);
  return () => {
    set({ returnTo: to ?? path, intent: 'customer' });
    router.push('/auth/phone');
  };
}
