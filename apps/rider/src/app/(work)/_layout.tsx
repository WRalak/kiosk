import { useWorkGate } from '@kiosk/authentication/work';
import { colors } from '@kiosk/ui';
import { Redirect, Stack } from 'expo-router';
import { Beacon } from '@/components/beacon';

/** Only for an approved rider. */
export default function WorkLayout() {
  const elsewhere = useWorkGate();
  if (elsewhere) return <Redirect href={elsewhere} />;
  return (
    <>
      <Beacon />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </>
  );
}
