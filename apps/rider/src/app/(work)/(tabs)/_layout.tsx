import { colors } from '@kiosk/ui';
import { History, House, Motorbike, Navigation, User, Wallet } from '@kiosk/ui/icons';
import { Strip, TabBar } from '@kiosk/ui/tabs';
import { useRouter } from 'expo-router';
import { Tabs } from 'expo-router/js-tabs';
import { t } from '@/i18n';
import { useJobs, useRider } from '@/lib/work';

export default function RiderTabs() {
  const router = useRouter();
  const jobs = useJobs().data;
  const online = useRider().data?.status === 'online';
  const active = jobs?.active;
  const next = active?.drops.find((d) => d.status === 'waiting');
  // Somebody riding has one thing to do, so offers don't call for attention then.
  const offers = !active && online ? (jobs?.offers.length ?? 0) : 0;
  return (
    <Tabs
      // Back goes to Home first, and out of the app from there.
      backBehavior="firstRoute"
      tabBar={(props) => (
        <TabBar
          {...props}
          role="rider"
          tabs={{
            home: { icon: House, label: t('tab.home') },
            jobs: {
              icon: Motorbike,
              label: t('tab.jobs'),
              count: offers,
              counted: t(offers === 1 ? 'nav.offerOne' : 'nav.offerMany', { n: offers }),
            },
            earnings: { icon: Wallet, label: t('tab.earnings') },
            history: { icon: History, label: t('tab.history') },
            account: { icon: User, label: t('tab.account') },
          }}
          above={() =>
            active && (
              <Strip
                icon={Navigation}
                title={next ? t('ride.yours', { number: next.number }) : t('ride.onDelivery')}
                note={next ? `${active.pickup.name} → ${next.estate}` : active.pickup.name}
                tint={colors.greenFill}
                ink={colors.white}
                onPress={() => router.push(`/job/${active.id}`)}
              />
            )
          }
        />
      )}
      screenOptions={{ headerShown: false, sceneStyle: { backgroundColor: colors.cream } }}
    >
      <Tabs.Screen name="home" />
      <Tabs.Screen name="jobs" />
      <Tabs.Screen name="earnings" />
      <Tabs.Screen name="history" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}
