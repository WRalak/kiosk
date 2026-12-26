import { useWorkGate } from '@kiosk/authentication/work';
import { colors } from '@kiosk/ui';
import { useRing } from '@kiosk/authentication/alerts';
import { Redirect, Stack } from 'expo-router';
import { t } from '@/i18n';
import { useShopOrders } from '@/lib/work';

/** Rings for new orders on every page, until they are answered. */
function Bell() {
  const waiting = useShopOrders().data?.orders.filter((o) => o.status === 'pending') ?? [];
  const n = waiting.length;
  useRing(
    waiting.map((o) => o.id),
    {
      title: t(n === 1 ? 'nav.newOne' : 'nav.newMany', { n }),
      body: t('nav.newNote'),
      path: n === 1 ? `/order/${waiting[0]!.id}` : '/orders',
    },
  );
  return null;
}

/** Only for an approved business and its staff. */
export default function WorkLayout() {
  const elsewhere = useWorkGate();
  if (elsewhere) return <Redirect href={elsewhere} />;
  return (
    <>
      <Bell />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </>
  );
}
