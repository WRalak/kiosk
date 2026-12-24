import { usePathname, useRouter } from 'expo-router';
import { useGuest } from '@/stores/guest';

/** Starts signing in, and comes back here (or to `to`) afterwards. */
export function useSignIn(to?: string) {
  const router = useRouter();
  const path = usePathname();
  return () => {
    useGuest.setState({ returnTo: to ?? path });
    router.push('/auth/phone');
  };
}
