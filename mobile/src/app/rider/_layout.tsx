import { Redirect, Stack } from 'expo-router';
import { Beacon } from '@/components/beacon';
import { colors } from '@/components/ui';
import { homeFor } from '@/lib/go';
import { useRole, useSession } from '@/stores/session';

export default function RiderLayout() {
  const role = useRole();
  const { me, signedIn } = useSession();
  if (role !== 'rider') return <Redirect href={signedIn ? homeFor(me) : '/'} />;
  return (
    <>
      <Beacon />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </>
  );
}
