import { useWorkGate } from '@kiosk/authentication/work';
import { colors } from '@kiosk/ui';
import { Redirect, Stack } from 'expo-router';

/** Only for an approved business and its staff. */
export default function WorkLayout() {
  const elsewhere = useWorkGate();
  if (elsewhere) return <Redirect href={elsewhere} />;
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />;
}
