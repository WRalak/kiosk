import { Redirect, Stack } from 'expo-router';
import { colors } from '@/components/ui';
import { homeFor } from '@/lib/go';
import { useRole, useSession } from '@/stores/session';

/** Guests may browse. Someone working as a business or rider goes to their own screens. */
export default function CustomerLayout() {
  const role = useRole();
  const me = useSession((s) => s.me);
  if (role !== 'customer') return <Redirect href={homeFor(me)} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
