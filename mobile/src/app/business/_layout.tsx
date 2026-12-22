import { Redirect, Stack } from 'expo-router';
import { colors } from '@/components/ui';
import { homeFor } from '@/lib/go';
import { useRole, useSession } from '@/stores/session';

export default function BusinessLayout() {
  const role = useRole();
  const { me, signedIn } = useSession();
  if (role !== 'business') return <Redirect href={signedIn ? homeFor(me) : '/'} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
