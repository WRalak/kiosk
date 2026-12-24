import type { Href } from 'expo-router';
import { useGuest } from '@/stores/guest';

/** Back to the page that asked them to sign in, or home. */
export function afterSignIn(): Href {
  const { returnTo } = useGuest.getState();
  useGuest.setState({ returnTo: null });
  return (returnTo as Href | null) ?? '/home';
}
