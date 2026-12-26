import { useWorkGate } from '@kiosk/authentication/work';
import { colors } from '@kiosk/ui';
import { Redirect, Stack } from 'expo-router';
import { useRing } from '@kiosk/authentication/alerts';
import { Beacon } from '@/components/beacon';
import { t } from '@/i18n';
import { useJobs, useRider } from '@/lib/work';

/** Rings for deliveries on offer, on every page. Never while riding: there is one thing to do then. */
function Bell() {
  const jobs = useJobs().data;
  const online = useRider().data?.status === 'online';
  const offers = online && !jobs?.active ? (jobs?.offers ?? []) : [];
  useRing(
    offers.map((o) => o.id),
    {
      title: t(offers.length === 1 ? 'nav.offerOne' : 'nav.offerMany', { n: offers.length }),
      body: t('nav.offerNote'),
      path: '/jobs',
    },
  );
  return null;
}

/** Only for an approved rider. */
export default function WorkLayout() {
  const elsewhere = useWorkGate();
  if (elsewhere) return <Redirect href={elsewhere} />;
  return (
    <>
      <Beacon />
      <Bell />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.cream } }} />
    </>
  );
}
